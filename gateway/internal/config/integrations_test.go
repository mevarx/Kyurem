package config

import (
	"crypto/sha256"
	"fmt"
	"os"
	"strings"
	"testing"
)

// TestIntegrationTokenConfiguration pins the opt-in connector credential
// rules: exact catalog IDs, environment-variable names, resolvable
// non-blank values, value uniqueness, separation from management/caller
// credentials, and writes only on an authenticated management API.
func TestIntegrationTokenConfiguration(t *testing.T) {
	const managementToken = "management-fixture-token"

	// loadWithEnv sets the synthetic environment values for one case and
	// loads the YAML. Every value is a local fixture, never a real token.
	loadWithEnv := func(t *testing.T, yaml string, env map[string]string) (*Config, error) {
		t.Helper()
		for name, value := range env {
			t.Setenv(name, value)
		}
		return LoadBytes([]byte(yaml))
	}

	base := `
listeners:
  a2a:
    addr: "127.0.0.1:8080"
  admin:
    addr: "127.0.0.1:8081"
management:
  auth_token: "` + managementToken + `"
agents:
  - name: echo
    upstreams:
      - url: http://127.0.0.1:9010
`

	t.Run("management disabled with YAML alias", func(t *testing.T) {
		yaml := strings.Replace(base, "management:\n", "management:\n  <<: {enabled: &off false}\n  enabled: *off\n", 1)
		cfg, err := LoadBytes([]byte(yaml))
		if err != nil {
			t.Fatal(err)
		}
		if cfg.Management.Enabled {
			t.Fatal("management must remain disabled when false is supplied through an alias")
		}
	})

	t.Run("unconfigured is valid", func(t *testing.T) {
		cfg, err := LoadBytes([]byte(base))
		if err != nil {
			t.Fatalf("load: %v", err)
		}
		tokens, err := cfg.IntegrationAuth()
		if err != nil {
			t.Fatalf("resolve: %v", err)
		}
		if len(tokens) != 0 {
			t.Fatalf("resolved %d tokens, want 0", len(tokens))
		}
	})

	t.Run("valid ten distinct values", func(t *testing.T) {
		ids := []string{
			"claude-code", "codex", "hermes", "opencode", "t3code",
			"cursor", "devin", "antigravity", "omp", "pi",
		}
		env := map[string]string{}
		var b strings.Builder
		b.WriteString(base)
		b.WriteString("integrations:\n  tokens:\n")
		for i, id := range ids {
			name := fmt.Sprintf("KYUREM_TEST_SYNC_VALID_%d", i)
			env[name] = fmt.Sprintf("local-sync-fixture-%02d", i)
			fmt.Fprintf(&b, "    %s: %s\n", id, name)
		}
		cfg, err := loadWithEnv(t, b.String(), env)
		if err != nil {
			t.Fatalf("load: %v", err)
		}
		tokens, err := cfg.IntegrationAuth()
		if err != nil {
			t.Fatalf("resolve: %v", err)
		}
		if len(tokens) != len(ids) {
			t.Fatalf("resolved %d tokens, want %d", len(tokens), len(ids))
		}
		for i, id := range ids {
			want := sha256.Sum256([]byte(env[fmt.Sprintf("KYUREM_TEST_SYNC_VALID_%d", i)]))
			if got := tokens[id]; got != want {
				t.Errorf("%s: hash mismatch", id)
			}
		}
	})

	t.Run("reject unknown id", func(t *testing.T) {
		yaml := base + "integrations:\n  tokens:\n    not-a-preset: KYUREM_TEST_SYNC_UNKNOWN\n"
		_, err := loadWithEnv(t, yaml, map[string]string{"KYUREM_TEST_SYNC_UNKNOWN": "local-fixture"})
		if err == nil || !strings.Contains(err.Error(), "integrations.tokens") ||
			!strings.Contains(err.Error(), "unknown") {
			t.Fatalf("error = %v, want integrations.tokens unknown-source error", err)
		}
	})

	t.Run("reject invalid environment name", func(t *testing.T) {
		yaml := base + "integrations:\n  tokens:\n    claude-code: \"not a valid name\"\n"
		_, err := LoadBytes([]byte(yaml))
		if err == nil || !strings.Contains(err.Error(), "integrations.tokens") ||
			!strings.Contains(err.Error(), "environment variable name") {
			t.Fatalf("error = %v, want integrations.tokens environment-name error", err)
		}
	})

	t.Run("reject missing environment variable", func(t *testing.T) {
		const name = "KYUREM_TEST_SYNC_MISSING_9F3A"
		old, had := os.LookupEnv(name)
		if err := os.Unsetenv(name); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if had {
				_ = os.Setenv(name, old)
			}
		})
		yaml := base + "integrations:\n  tokens:\n    claude-code: " + name + "\n"
		_, err := LoadBytes([]byte(yaml))
		if err == nil || !strings.Contains(err.Error(), "claude-code") ||
			!strings.Contains(err.Error(), name) {
			t.Fatalf("error = %v, want claude-code/%s unset error", err, name)
		}
	})

	t.Run("reject blank environment value", func(t *testing.T) {
		yaml := base + "integrations:\n  tokens:\n    codex: KYUREM_TEST_SYNC_BLANK\n"
		_, err := loadWithEnv(t, yaml, map[string]string{"KYUREM_TEST_SYNC_BLANK": "   "})
		if err == nil || !strings.Contains(err.Error(), "codex") ||
			!strings.Contains(err.Error(), "non-empty") {
			t.Fatalf("error = %v, want codex non-empty error", err)
		}
	})

	t.Run("reject surrounding whitespace", func(t *testing.T) {
		yaml := base + "integrations:\n  tokens:\n    hermes: KYUREM_TEST_SYNC_SPACED\n"
		_, err := loadWithEnv(t, yaml, map[string]string{"KYUREM_TEST_SYNC_SPACED": " padded-fixture "})
		if err == nil || !strings.Contains(err.Error(), "hermes") {
			t.Fatalf("error = %v, want hermes whitespace error", err)
		}
	})

	t.Run("reject duplicate values across sources", func(t *testing.T) {
		yaml := base + `integrations:
  tokens:
    claude-code: KYUREM_TEST_SYNC_DUP_A
    codex: KYUREM_TEST_SYNC_DUP_B
`
		_, err := loadWithEnv(t, yaml, map[string]string{
			"KYUREM_TEST_SYNC_DUP_A": "same-local-fixture",
			"KYUREM_TEST_SYNC_DUP_B": "same-local-fixture",
		})
		if err == nil || !strings.Contains(err.Error(), "duplicate") {
			t.Fatalf("error = %v, want duplicate-token error", err)
		}
	})

	t.Run("reject management token reuse", func(t *testing.T) {
		yaml := base + "integrations:\n  tokens:\n    devin: KYUREM_TEST_SYNC_MGMT_DUP\n"
		_, err := loadWithEnv(t, yaml, map[string]string{"KYUREM_TEST_SYNC_MGMT_DUP": managementToken})
		if err == nil || !strings.Contains(err.Error(), "management") ||
			!strings.Contains(err.Error(), "devin") {
			t.Fatalf("error = %v, want management-token reuse error", err)
		}
	})

	t.Run("reject caller token reuse", func(t *testing.T) {
		yaml := `
listeners:
  a2a:
    addr: "127.0.0.1:8080"
  admin:
    addr: "127.0.0.1:8081"
management:
  auth_token: "` + managementToken + `"
callers:
  mode: required
  bearer_tokens:
    - name: operator
      token: "shared-caller-fixture"
agents:
  - name: echo
    upstreams:
      - url: http://127.0.0.1:9010
integrations:
  tokens:
    cursor: KYUREM_TEST_SYNC_CALLER_DUP
`
		_, err := loadWithEnv(t, yaml, map[string]string{"KYUREM_TEST_SYNC_CALLER_DUP": "shared-caller-fixture"})
		if err == nil || !strings.Contains(err.Error(), "caller") ||
			!strings.Contains(err.Error(), "cursor") {
			t.Fatalf("error = %v, want caller-token reuse error", err)
		}
	})

	t.Run("reject writes when management disabled", func(t *testing.T) {
		yaml := `
listeners:
  a2a:
    addr: "127.0.0.1:8080"
  admin:
    addr: "127.0.0.1:8081"
management:
  enabled: false
  auth_token: "` + managementToken + `"
agents:
  - name: echo
    upstreams:
      - url: http://127.0.0.1:9010
integrations:
  tokens:
    omp: KYUREM_TEST_SYNC_MGMT_OFF
`
		_, err := loadWithEnv(t, yaml, map[string]string{"KYUREM_TEST_SYNC_MGMT_OFF": "local-fixture"})
		if err == nil || !strings.Contains(err.Error(), "management.enabled") {
			t.Fatalf("error = %v, want management.enabled error", err)
		}
	})

	t.Run("reject writes without management auth even on loopback", func(t *testing.T) {
		yaml := `
listeners:
  a2a:
    addr: "127.0.0.1:8080"
  admin:
    addr: "127.0.0.1:8081"
agents:
  - name: echo
    upstreams:
      - url: http://127.0.0.1:9010
integrations:
  tokens:
    pi: KYUREM_TEST_SYNC_NO_AUTH
`
		_, err := loadWithEnv(t, yaml, map[string]string{"KYUREM_TEST_SYNC_NO_AUTH": "local-fixture"})
		if err == nil || !strings.Contains(err.Error(), "management.auth_token") {
			t.Fatalf("error = %v, want management.auth_token error", err)
		}
	})
}
