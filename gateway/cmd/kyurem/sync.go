package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/kyurem-project/kyurem/gateway/internal/integrations"
)

// syncTimeout bounds one sender attempt. There is no retry: a failed report
// must stay visible to the operator instead of being duplicated silently.
const syncTimeout = 5 * time.Second

// syncEvent is the complete wire object the sender emits.
type syncEvent struct {
	Version int    `json:"version"`
	Outcome string `json:"outcome"`
}

// runSync is the process entrypoint for `kyurem sync`.
func runSync(args []string) int {
	return runSyncCommand(args, os.Stdout, os.Stderr)
}

// runSyncCommand validates the arguments and sends one connector event.
// Exit codes: 0 accepted, 2 invalid arguments/configuration, 1 transport or
// status failure. Error output carries only safe categories and status
// codes, never the credential or the response body.
func runSyncCommand(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("sync", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	source := fs.String("source", "", "connector preset id")
	baseURL := fs.String("url", "", "management origin (scheme://host[:port])")
	outcome := fs.String("outcome", "", "ok or error")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			printSyncUsage(stdout)
			return 0
		}
		fmt.Fprintln(stderr, "sync: invalid arguments")
		return 2
	}
	if fs.NArg() != 0 {
		fmt.Fprintln(stderr, "sync: invalid arguments")
		return 2
	}
	if *source == "" || *baseURL == "" || *outcome == "" {
		fmt.Fprintln(stderr, "sync: --source, --url and --outcome are required")
		return 2
	}
	if !integrations.Known(*source) {
		fmt.Fprintln(stderr, "sync: unknown --source")
		return 2
	}
	if *outcome != "ok" && *outcome != "error" {
		fmt.Fprintln(stderr, "sync: --outcome must be ok or error")
		return 2
	}
	token := os.Getenv("KYUREM_SYNC_TOKEN")
	if strings.TrimSpace(token) == "" || strings.TrimSpace(token) != token {
		fmt.Fprintln(stderr, "sync: KYUREM_SYNC_TOKEN is required")
		return 2
	}
	endpoint, err := syncEndpoint(*baseURL, *source)
	if err != nil {
		fmt.Fprintln(stderr, "sync: invalid --url")
		return 2
	}

	body, err := json.Marshal(syncEvent{Version: 1, Outcome: *outcome})
	if err != nil {
		fmt.Fprintln(stderr, "sync: invalid event")
		return 2
	}
	req, err := http.NewRequest(http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		fmt.Fprintln(stderr, "sync: invalid request")
		return 2
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{
		Timeout: syncTimeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		fmt.Fprintln(stderr, "sync: transport error")
		return 1
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode != http.StatusNoContent {
		fmt.Fprintf(stderr, "sync: server returned status %d\n", resp.StatusCode)
		return 1
	}
	fmt.Fprintf(stdout, "Synced %s\n", *source)
	return 0
}

// printSyncUsage lists the accepted flags and catalog IDs without a network
// call or credential requirement.
func printSyncUsage(w io.Writer) {
	fmt.Fprintln(w, "Usage: kyurem sync --source <id> --url <origin> --outcome <ok|error>")
	fmt.Fprintln(w, "")
	fmt.Fprintln(w, "Sends one opt-in connector activity event. The bearer token is read")
	fmt.Fprintln(w, "only from KYUREM_SYNC_TOKEN. Sources:")
	for _, p := range integrations.Catalog() {
		fmt.Fprintf(w, "  %-12s %s\n", p.ID, p.Label)
	}
}

// syncEndpoint validates the management origin and builds the scoped writer
// URL. Plain HTTP is loopback-only; credentials, paths other than "/", query
// strings and fragments are rejected so the origin cannot be ambiguous.
func syncEndpoint(base, source string) (string, error) {
	if !integrations.Known(source) {
		return "", errors.New("unknown source")
	}
	u, err := url.Parse(base)
	if err != nil {
		return "", err
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", errors.New("scheme must be http or https")
	}
	if u.Host == "" {
		return "", errors.New("missing host")
	}
	if u.User != nil {
		return "", errors.New("URL must not contain credentials")
	}
	if (u.Path != "" && u.Path != "/") || u.RawPath != "" {
		return "", errors.New("URL must be an origin without a path")
	}
	if u.RawQuery != "" || u.ForceQuery {
		return "", errors.New("URL must not contain a query")
	}
	if u.Fragment != "" || u.RawFragment != "" {
		return "", errors.New("URL must not contain a fragment")
	}
	if u.Scheme == "http" && !isLoopbackHost(u.Hostname()) {
		return "", errors.New("plain HTTP is only allowed for loopback")
	}
	u.Path = "/api/v1/integrations/" + url.PathEscape(source) + "/events"
	return u.String(), nil
}

// isLoopbackHost accepts localhost and loopback IP literals only.
func isLoopbackHost(host string) bool {
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
