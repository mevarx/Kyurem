package mgmtapi

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/kyurem-project/kyurem/gateway/internal/config"
	"github.com/kyurem-project/kyurem/gateway/internal/storage"
)

func TestAgentsReportBreakerState(t *testing.T) {
	reg := testRegistry(t,
		config.AgentReg{Name: "calm", Upstreams: []config.Upstream{{URL: "http://calm:9000"}}},
		config.AgentReg{Name: "split", Upstreams: []config.Upstream{{URL: "http://split-a:9000"}, {URL: "http://split-b:9000"}}},
		config.AgentReg{Name: "probing", Upstreams: []config.Upstream{{URL: "http://probing:9000"}}},
	)
	states := map[string]string{
		"http://split-b:9000": "open",
		"http://probing:9000": "half_open",
	}
	fq := &fakeQueries{
		agentStats: func(context.Context, storage.Window) ([]storage.AgentStats, error) { return nil, nil },
	}
	h := newTestHandler(t, fq, func(d *Deps) {
		d.Registry = reg
		d.BreakerState = func(upstream string) string {
			if s, ok := states[upstream]; ok {
				return s
			}
			return "closed"
		}
	})

	rec := do(t, h, http.MethodGet, "/api/v1/agents", testToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("agents: got %d, want 200 (body %q)", rec.Code, rec.Body.String())
	}
	var resp agentsResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode agents: %v", err)
	}
	got := map[string]string{}
	for _, item := range resp.Items {
		got[item.Name] = item.BreakerState
	}
	want := map[string]string{"calm": "closed", "split": "open", "probing": "half_open"}
	for name, state := range want {
		if got[name] != state {
			t.Errorf("breaker_state for %s: got %q, want %q", name, got[name], state)
		}
	}
}

func TestProbesFollowLifecycleFlags(t *testing.T) {
	healthy, ready := true, true
	h := newTestHandler(t, &fakeQueries{}, func(d *Deps) {
		d.Healthy = func() bool { return healthy }
		d.Ready = func() bool { return ready }
	})

	for _, path := range []string{"/healthz", "/readyz"} {
		if rec := do(t, h, http.MethodGet, path, ""); rec.Code != http.StatusOK {
			t.Fatalf("%s while serving: got %d, want 200", path, rec.Code)
		}
	}
	healthy, ready = false, false
	for _, path := range []string{"/healthz", "/readyz"} {
		if rec := do(t, h, http.MethodGet, path, ""); rec.Code != http.StatusServiceUnavailable {
			t.Fatalf("%s while draining: got %d, want 503", path, rec.Code)
		}
	}
}

func TestParseRelativeDurationRejectsOverflow(t *testing.T) {
	for _, raw := range []string{"999999999w", "9223372036854775807s", "99999999999999999999h"} {
		if d, err := parseRelativeDuration(raw); err == nil {
			t.Errorf("parseRelativeDuration(%q) = %v, want an error", raw, d)
		}
	}
	if d, err := parseRelativeDuration("2w"); err != nil || d.Hours() != 336 {
		t.Errorf("parseRelativeDuration(2w) = %v, %v; want 336h", d, err)
	}
}
