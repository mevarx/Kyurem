package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kyurem-project/kyurem/gateway/internal/integrations"
)

const processManagementToken = "local-process-management-fixture"

// safeBuffer collects child output without racing the test reader.
type safeBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *safeBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *safeBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// gatewayProc is one real `kyurem serve` child process.
type gatewayProc struct {
	cmd  *exec.Cmd
	done chan struct{}
	logs *safeBuffer

	mu       sync.Mutex
	waitErr  error
	finished bool
}

func startGateway(t *testing.T, bin, configPath string, env []string) *gatewayProc {
	t.Helper()
	cmd := exec.Command(bin, "serve", "--config", configPath)
	cmd.Env = env
	logs := &safeBuffer{}
	cmd.Stdout = logs
	cmd.Stderr = logs
	if err := cmd.Start(); err != nil {
		t.Fatalf("start gateway: %v", err)
	}
	g := &gatewayProc{cmd: cmd, done: make(chan struct{}), logs: logs}
	go func() {
		err := cmd.Wait()
		g.mu.Lock()
		g.waitErr = err
		g.finished = true
		g.mu.Unlock()
		close(g.done)
	}()
	t.Cleanup(func() { g.stop(t) })
	return g
}

func (g *gatewayProc) exited() bool {
	select {
	case <-g.done:
		return true
	default:
		return false
	}
}

func (g *gatewayProc) err() error {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.waitErr
}

func (g *gatewayProc) stop(t *testing.T) {
	t.Helper()
	if g.exited() {
		return
	}
	_ = g.cmd.Process.Kill()
	select {
	case <-g.done:
	case <-time.After(10 * time.Second):
		t.Errorf("gateway process did not exit after kill")
	}
}

// waitHealth polls the management health probe until the gateway is up.
func waitHealth(t *testing.T, g *gatewayProc, origin string) {
	t.Helper()
	client := &http.Client{Timeout: 500 * time.Millisecond}
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		if g.exited() {
			t.Fatalf("gateway exited during startup: %v\n%s", g.err(), g.logs.String())
		}
		resp, err := client.Get(origin + "/healthz")
		if err == nil {
			_, _ = io.Copy(io.Discard, resp.Body)
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				return
			}
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatalf("gateway did not become healthy\n%s", g.logs.String())
}

// TestSyncProcessAllPresets is the real-process gate: it builds the kyurem
// binary, starts a gateway from a temp config with synthetic credentials,
// sends one event for every catalog preset through the installed CLI, reads
// all ten back through the authenticated management API, and then verifies
// that connection configuration survives a restart while activity resets.
func TestSyncProcessAllPresets(t *testing.T) {
	bin := filepath.Join(t.TempDir(), "kyurem")
	if runtime.GOOS == "windows" {
		bin += ".exe"
	}
	build := exec.Command("go", "build", "-o", bin, ".")
	build.Env = os.Environ()
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build kyurem: %v\n%s", err, out)
	}

	tokens := make(map[string]string, len(integrations.Catalog()))
	for i, p := range integrations.Catalog() {
		tokens[p.ID] = fmt.Sprintf("local-process-sync-fixture-%02d", i)
	}

	writeConfig := func(t *testing.T) (path, origin string) {
		t.Helper()
		a2aPort := freePort(t)
		adminPort := freePort(t)
		mgmtPort := freePort(t)
		var b strings.Builder
		fmt.Fprintf(&b, `listeners:
  a2a:
    addr: "127.0.0.1:%d"
  admin:
    addr: "127.0.0.1:%d"
  mgmt:
    addr: "127.0.0.1:%d"
management:
  enabled: true
  auth_token: %q
  storage:
    driver: memory
integrations:
  tokens:
`, a2aPort, adminPort, mgmtPort, processManagementToken)
		for i, p := range integrations.Catalog() {
			fmt.Fprintf(&b, "    %s: KYUREM_PROCESS_SYNC_TOKEN_%02d\n", p.ID, i)
		}
		b.WriteString(`agents:
  - name: echo
    upstreams:
      - url: http://127.0.0.1:1
logging:
  level: error
`)
		path = filepath.Join(t.TempDir(), "kyurem.yaml")
		if err := os.WriteFile(path, []byte(b.String()), 0o600); err != nil {
			t.Fatal(err)
		}
		return path, fmt.Sprintf("http://127.0.0.1:%d", mgmtPort)
	}

	baseEnv := func(extra map[string]string) []string {
		env := make([]string, 0, len(os.Environ())+len(extra))
		for _, kv := range os.Environ() {
			name, _, _ := strings.Cut(kv, "=")
			if strings.HasPrefix(name, "KYUREM_") {
				continue
			}
			env = append(env, kv)
		}
		for k, v := range extra {
			env = append(env, k+"="+v)
		}
		return env
	}

	configPath, origin := writeConfig(t)
	env := baseEnv(nil)
	for i, p := range integrations.Catalog() {
		env = append(env, fmt.Sprintf("KYUREM_PROCESS_SYNC_TOKEN_%02d=%s", i, tokens[p.ID]))
	}
	g := startGateway(t, bin, configPath, env)
	waitHealth(t, g, origin)

	// Initial readback: ten rows, all configured, no activity yet.
	initial := readIntegrations(t, origin, processManagementToken)
	assertTenConfigured(t, initial, false)

	// A producer credential cannot read the management list.
	req, _ := http.NewRequest(http.MethodGet, origin+"/api/v1/integrations", nil)
	req.Header.Set("Authorization", "Bearer "+tokens["claude-code"])
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_, _ = io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("producer token list status = %d, want 401", resp.StatusCode)
	}

	// A cross-source credential is rejected at the writer.
	code, stdout, stderr := runBinary(t, bin, baseEnv(map[string]string{
		"KYUREM_SYNC_TOKEN": tokens["claude-code"],
	}), "sync", "--source", "codex", "--url", origin, "--outcome", "ok")
	if code != 1 {
		t.Fatalf("cross-source exit = %d, want 1 (stdout %q stderr %q)", code, stdout, stderr)
	}
	if !strings.Contains(stderr, "401") {
		t.Fatalf("cross-source stderr = %q, want 401", stderr)
	}
	if strings.Contains(stderr, tokens["claude-code"]) {
		t.Fatal("cross-source stderr echoed the credential")
	}
	assertTenConfigured(t, readIntegrations(t, origin, processManagementToken), false)

	// Every preset can send through the real binary and be read back.
	for _, p := range integrations.Catalog() {
		code, stdout, stderr := runBinary(t, bin, baseEnv(map[string]string{
			"KYUREM_SYNC_TOKEN": tokens[p.ID],
		}), "sync", "--source", p.ID, "--url", origin, "--outcome", "ok")
		if code != 0 {
			t.Fatalf("%s sync exit = %d (stdout %q stderr %q)", p.ID, code, stdout, stderr)
		}
		if stdout != "Synced "+p.ID+"\n" {
			t.Fatalf("%s stdout = %q", p.ID, stdout)
		}
	}
	after := readIntegrations(t, origin, processManagementToken)
	assertTenConfigured(t, after, true)
	for _, row := range after {
		if row.LastOutcome != "ok" {
			t.Errorf("%s outcome = %q, want ok", row.ID, row.LastOutcome)
		}
		seen, err := time.Parse(time.RFC3339, row.LastSeenAt)
		if err != nil {
			t.Errorf("%s last_seen_at = %q: %v", row.ID, row.LastSeenAt, err)
			continue
		}
		if age := time.Since(seen); age < -time.Minute || age > 10*time.Minute {
			t.Errorf("%s last_seen_at is not a fresh server timestamp: %s", row.ID, seen)
		}
	}

	// Restart with the same credentials: configuration remains, activity
	// resets because the snapshot is process-local.
	g.stop(t)
	configPath, origin = writeConfig(t)
	g = startGateway(t, bin, configPath, env)
	waitHealth(t, g, origin)
	assertTenConfigured(t, readIntegrations(t, origin, processManagementToken), false)

	// The CLI is still usable against the restarted process.
	code, stdout, stderr = runBinary(t, bin, baseEnv(map[string]string{
		"KYUREM_SYNC_TOKEN": tokens["pi"],
	}), "sync", "--source", "pi", "--url", origin, "--outcome", "error")
	if code != 0 || stdout != "Synced pi\n" {
		t.Fatalf("post-restart sync = %d/%q (stderr %q)", code, stdout, stderr)
	}
	after = readIntegrations(t, origin, processManagementToken)
	for _, row := range after {
		if row.ID == "pi" {
			if row.LastOutcome != "error" {
				t.Errorf("post-restart pi outcome = %q, want error", row.LastOutcome)
			}
		} else if row.LastSeenAt != "" || row.LastOutcome != "" {
			t.Errorf("post-restart row %s = %+v, want null", row.ID, row)
		}
	}
}

// integrationRow is the process-level readback shape. The timestamp stays
// raw so null and an RFC3339 string can both be asserted.
type integrationRow struct {
	ID          string `json:"id"`
	Label       string `json:"label"`
	Configured  bool   `json:"configured"`
	LastSeenAt  string `json:"last_seen_at"`
	LastOutcome string `json:"last_outcome"`
}

func readIntegrations(t *testing.T, origin, token string) []integrationRow {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, origin+"/api/v1/integrations", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("GET integrations: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET integrations status = %d", resp.StatusCode)
	}
	var payload struct {
		Items []integrationRow `json:"items"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		t.Fatalf("decode integrations: %v", err)
	}
	return payload.Items
}

func assertTenConfigured(t *testing.T, rows []integrationRow, wantActivity bool) {
	t.Helper()
	catalog := integrations.Catalog()
	if len(rows) != len(catalog) {
		t.Fatalf("rows = %d, want %d", len(rows), len(catalog))
	}
	for i, row := range rows {
		if row.ID != catalog[i].ID || row.Label != catalog[i].Label {
			t.Errorf("row %d = %q/%q, want %q/%q", i, row.ID, row.Label, catalog[i].ID, catalog[i].Label)
		}
		if !row.Configured {
			t.Errorf("%s configured = false", row.ID)
		}
		if !wantActivity && (row.LastSeenAt != "" || row.LastOutcome != "") {
			t.Errorf("%s has activity %q/%q, want null", row.ID, row.LastSeenAt, row.LastOutcome)
		}
	}
}

func runBinary(t *testing.T, bin string, env []string, args ...string) (int, string, string) {
	t.Helper()
	cmd := exec.Command(bin, args...)
	cmd.Env = env
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	if err == nil {
		return 0, stdout.String(), stderr.String()
	}
	var exitErr *exec.ExitError
	if !errors.As(err, &exitErr) {
		t.Fatalf("run %s: %v", strings.Join(args, " "), err)
	}
	return exitErr.ExitCode(), stdout.String(), stderr.String()
}

func freePort(t *testing.T) int {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port
}
