package main

import (
	"bytes"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/kyurem-project/kyurem/gateway/internal/integrations"
)

// TestSyncCommand pins the `kyurem sync` contract: exact request shape, a
// token only from KYUREM_SYNC_TOKEN, loopback-only plain HTTP, no redirects,
// no retries, and safe error output that never echoes the credential.
func TestSyncCommand(t *testing.T) {
	const token = "local-claude-sync-fixture"

	run := func(t *testing.T, args ...string) (int, string, string) {
		t.Helper()
		var stdout, stderr bytes.Buffer
		code := runSyncCommand(args, &stdout, &stderr)
		return code, stdout.String(), stderr.String()
	}

	t.Run("help exits 0 and lists presets", func(t *testing.T) {
		unsetEnv(t, "KYUREM_SYNC_TOKEN")
		code, stdout, stderr := run(t, "--help")
		if code != 0 {
			t.Fatalf("exit = %d, want 0 (stderr %q)", code, stderr)
		}
		if !strings.Contains(stdout, "Usage: kyurem sync") {
			t.Errorf("stdout = %q, want usage", stdout)
		}
		for _, p := range integrations.Catalog() {
			if !strings.Contains(stdout, p.ID) {
				t.Errorf("usage missing preset %q", p.ID)
			}
		}
		if stderr != "" {
			t.Errorf("stderr = %q, want empty", stderr)
		}
	})

	t.Run("success sends exact request", func(t *testing.T) {
		t.Setenv("KYUREM_SYNC_TOKEN", token)
		type captured struct {
			method, path, auth, contentType, body string
		}
		var got captured
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			body, _ := io.ReadAll(r.Body)
			got = captured{
				method:      r.Method,
				path:        r.URL.Path,
				auth:        r.Header.Get("Authorization"),
				contentType: r.Header.Get("Content-Type"),
				body:        string(body),
			}
			w.WriteHeader(http.StatusNoContent)
		}))
		defer srv.Close()

		code, stdout, stderr := run(t, "--source", "claude-code", "--url", srv.URL, "--outcome", "error")
		if code != 0 {
			t.Fatalf("exit = %d, want 0 (stderr %q)", code, stderr)
		}
		if stdout != "Synced claude-code\n" {
			t.Fatalf("stdout = %q, want %q", stdout, "Synced claude-code\n")
		}
		if stderr != "" {
			t.Errorf("stderr = %q, want empty", stderr)
		}
		if got.method != http.MethodPost {
			t.Errorf("method = %q, want POST", got.method)
		}
		if got.path != "/api/v1/integrations/claude-code/events" {
			t.Errorf("path = %q", got.path)
		}
		if got.auth != "Bearer "+token {
			t.Errorf("Authorization = %q", got.auth)
		}
		if got.contentType != "application/json" {
			t.Errorf("Content-Type = %q", got.contentType)
		}
		if got.body != `{"version":1,"outcome":"error"}` {
			t.Errorf("body = %q", got.body)
		}
	})

	t.Run("invalid arguments exit 2 safely", func(t *testing.T) {
		t.Setenv("KYUREM_SYNC_TOKEN", token)
		cases := map[string][]string{
			"missing source":    {"--url", "http://127.0.0.1:1", "--outcome", "ok"},
			"unknown source":    {"--source", "not-a-preset", "--url", "http://127.0.0.1:1", "--outcome", "ok"},
			"invalid outcome":   {"--source", "claude-code", "--url", "http://127.0.0.1:1", "--outcome", "warning"},
			"missing url":       {"--source", "claude-code", "--outcome", "ok"},
			"url credentials":   {"--source", "claude-code", "--url", "http://user:pass@127.0.0.1:1", "--outcome", "ok"},
			"url query":         {"--source", "claude-code", "--url", "http://127.0.0.1:1?x=1", "--outcome", "ok"},
			"url fragment":      {"--source", "claude-code", "--url", "http://127.0.0.1:1#x", "--outcome", "ok"},
			"url path":          {"--source", "claude-code", "--url", "http://127.0.0.1:1/base", "--outcome", "ok"},
			"non-local plain":   {"--source", "claude-code", "--url", "http://example.com", "--outcome", "ok"},
			"unknown flag":      {"--source", "claude-code", "--url", "http://127.0.0.1:1", "--outcome", "ok", "--wat"},
			"trailing argument": {"--source", "claude-code", "--url", "http://127.0.0.1:1", "--outcome", "ok", "junk"},
		}
		for name, args := range cases {
			t.Run(name, func(t *testing.T) {
				code, stdout, stderr := run(t, args...)
				if code != 2 {
					t.Fatalf("exit = %d, want 2 (stderr %q)", code, stderr)
				}
				if stdout != "" {
					t.Errorf("stdout = %q, want empty", stdout)
				}
				if stderr == "" {
					t.Error("stderr is empty, want a safe diagnostic")
				}
				if strings.Contains(stderr, token) {
					t.Error("stderr echoed the credential")
				}
			})
		}
	})

	t.Run("missing token exits 2", func(t *testing.T) {
		unsetEnv(t, "KYUREM_SYNC_TOKEN")
		code, stdout, stderr := run(t, "--source", "claude-code", "--url", "http://127.0.0.1:1", "--outcome", "ok")
		if code != 2 {
			t.Fatalf("exit = %d, want 2 (stderr %q)", code, stderr)
		}
		if stdout != "" || stderr == "" {
			t.Fatalf("stdout/stderr = %q/%q", stdout, stderr)
		}
	})

	t.Run("remote https passes validation without dialing", func(t *testing.T) {
		if _, err := syncEndpoint("https://example.com", "codex"); err != nil {
			t.Fatalf("https origin rejected: %v", err)
		}
	})

	t.Run("credential never appears in status errors", func(t *testing.T) {
		t.Setenv("KYUREM_SYNC_TOKEN", token)
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"error":{"code":"unauthorized","message":"no"}}`))
		}))
		defer srv.Close()
		code, stdout, stderr := run(t, "--source", "codex", "--url", srv.URL, "--outcome", "ok")
		if code != 1 {
			t.Fatalf("exit = %d, want 1 (stderr %q)", code, stderr)
		}
		if stdout != "" {
			t.Errorf("stdout = %q, want empty", stdout)
		}
		if strings.Contains(stderr, token) {
			t.Error("stderr echoed the credential")
		}
		if !strings.Contains(stderr, "401") {
			t.Errorf("stderr = %q, want status 401", stderr)
		}
	})

	t.Run("transport error is safe", func(t *testing.T) {
		t.Setenv("KYUREM_SYNC_TOKEN", token)
		ln, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		addr := ln.Addr().String()
		_ = ln.Close()
		code, stdout, stderr := run(t, "--source", "pi", "--url", "http://"+addr, "--outcome", "ok")
		if code != 1 {
			t.Fatalf("exit = %d, want 1 (stderr %q)", code, stderr)
		}
		if stdout != "" {
			t.Errorf("stdout = %q, want empty", stdout)
		}
		if strings.Contains(stderr, token) {
			t.Error("stderr echoed the credential")
		}
		if !strings.Contains(stderr, "transport") {
			t.Errorf("stderr = %q, want a transport category", stderr)
		}
	})

	t.Run("redirect is not followed", func(t *testing.T) {
		t.Setenv("KYUREM_SYNC_TOKEN", token)
		var followed atomic.Bool
		target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			followed.Store(true)
			w.WriteHeader(http.StatusNoContent)
		}))
		defer target.Close()
		redirector := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, target.URL+"/api/v1/integrations/claude-code/events", http.StatusTemporaryRedirect)
		}))
		defer redirector.Close()

		code, stdout, stderr := run(t, "--source", "claude-code", "--url", redirector.URL, "--outcome", "ok")
		if code != 1 {
			t.Fatalf("exit = %d, want 1 (stderr %q)", code, stderr)
		}
		if stdout != "" {
			t.Errorf("stdout = %q, want empty", stdout)
		}
		if followed.Load() {
			t.Error("redirect target was requested")
		}
		if !strings.Contains(stderr, "307") && !strings.Contains(stderr, "3") {
			t.Errorf("stderr = %q, want a redirect status diagnostic", stderr)
		}
	})

	t.Run("non-204 is not success and is not retried", func(t *testing.T) {
		t.Setenv("KYUREM_SYNC_TOKEN", token)
		var attempts atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			attempts.Add(1)
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"ok":true}`))
		}))
		defer srv.Close()
		code, stdout, stderr := run(t, "--source", "hermes", "--url", srv.URL, "--outcome", "ok")
		if code != 1 {
			t.Fatalf("exit = %d, want 1", code)
		}
		if stdout != "" {
			t.Errorf("stdout = %q, want empty", stdout)
		}
		if !strings.Contains(stderr, "200") {
			t.Errorf("stderr = %q, want status 200", stderr)
		}
		if got := attempts.Load(); got != 1 {
			t.Errorf("attempts = %d, want exactly 1 (no retry)", got)
		}
	})
}

// unsetEnv removes an environment variable for the duration of a test.
func unsetEnv(t *testing.T, name string) {
	t.Helper()
	old, had := os.LookupEnv(name)
	if err := os.Unsetenv(name); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if had {
			_ = os.Setenv(name, old)
		}
	})
}
