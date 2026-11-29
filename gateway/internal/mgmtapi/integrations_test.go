package mgmtapi

import (
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/kyurem-project/kyurem/gateway/internal/integrations"
)

// integrationToken is the synthetic producer credential for one source.
func integrationToken(id string) string { return "local-" + id + "-fixture" }

// integrationCredentials builds a distinct producer token for every preset.
func integrationCredentials() map[string]string {
	creds := make(map[string]string)
	for _, p := range integrations.Catalog() {
		creds[p.ID] = integrationToken(p.ID)
	}
	return creds
}

// tokenHashes hashes synthetic credentials exactly like config does at
// runtime; the handler receives only fixed-size hashes.
func tokenHashes(creds map[string]string) map[string][sha256.Size]byte {
	hashes := make(map[string][sha256.Size]byte, len(creds))
	for id, token := range creds {
		hashes[id] = sha256.Sum256([]byte(token))
	}
	return hashes
}

// newIntegrationHandler wires the management API with connector state.
func newIntegrationHandler(t *testing.T, activity *integrations.Activity, creds map[string]string) http.Handler {
	t.Helper()
	return newTestHandler(t, &fakeQueries{}, func(d *Deps) {
		d.Integrations = activity
		d.IntegrationTokens = tokenHashes(creds)
	})
}

// postIntegration sends one writer request.
func postIntegration(t *testing.T, h http.Handler, source, token, contentType, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/integrations/"+source+"/events", strings.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// TestIntegrationList pins the read model: ten catalog rows, stable order,
// management auth only, null activity until an accepted event, and a
// producer credential cannot read the list.
func TestIntegrationList(t *testing.T) {
	creds := integrationCredentials()
	activity := integrations.NewActivity(presetIDs())
	h := newIntegrationHandler(t, activity, creds)

	// Management auth is required, and a producer token is not accepted.
	for _, token := range []string{"", "wrong", integrationToken("claude-code")} {
		rec := do(t, h, http.MethodGet, "/api/v1/integrations", token)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("GET with token %q: got %d, want 401", token, rec.Code)
		}
		if env := decodeError(t, rec); env.Error.Code != "unauthorized" {
			t.Fatalf("GET with token %q: code %q, want unauthorized", token, env.Error.Code)
		}
	}

	rec := do(t, h, http.MethodGet, "/api/v1/integrations", testToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET: got %d (body %q)", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}

	var raw struct {
		Items []map[string]json.RawMessage `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &raw); err != nil {
		t.Fatalf("decode: %v (body %q)", err, rec.Body.String())
	}
	if len(raw.Items) != len(integrations.Catalog()) {
		t.Fatalf("items = %d, want %d", len(raw.Items), len(integrations.Catalog()))
	}
	for i, item := range raw.Items {
		if len(item) != 5 {
			t.Errorf("item %d has %d fields, want exactly id/label/configured/last_seen_at/last_outcome", i, len(item))
		}
		for _, key := range []string{"id", "label", "configured", "last_seen_at", "last_outcome"} {
			if _, ok := item[key]; !ok {
				t.Errorf("item %d missing %q", i, key)
			}
		}
	}

	var list struct {
		Items []integrations.Status `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode statuses: %v", err)
	}
	catalog := integrations.Catalog()
	for i, row := range list.Items {
		if row.ID != catalog[i].ID || row.Label != catalog[i].Label {
			t.Errorf("row %d = %q/%q, want %q/%q", i, row.ID, row.Label, catalog[i].ID, catalog[i].Label)
		}
		if !row.Configured {
			t.Errorf("row %s: configured=false", row.ID)
		}
		if row.LastSeenAt != nil || row.LastOutcome != nil {
			t.Errorf("row %s: activity = %v/%v, want null", row.ID, row.LastSeenAt, row.LastOutcome)
		}
	}

	// One accepted observation shows up only on its row.
	activity.Record("claude-code", "ok", fixedNow)
	rec = do(t, h, http.MethodGet, "/api/v1/integrations", testToken)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET after record: got %d", rec.Code)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode statuses: %v", err)
	}
	claude := findIntegration(t, list.Items, "claude-code")
	if claude.LastSeenAt == nil || claude.LastSeenAt.Format(time.RFC3339) != "2026-03-01T12:00:00Z" {
		t.Errorf("last_seen_at = %v, want 2026-03-01T12:00:00Z", claude.LastSeenAt)
	}
	if claude.LastOutcome == nil || *claude.LastOutcome != "ok" {
		t.Errorf("last_outcome = %v, want ok", claude.LastOutcome)
	}
	if codex := findIntegration(t, list.Items, "codex"); codex.LastSeenAt != nil || codex.LastOutcome != nil {
		t.Errorf("codex row has activity: %+v", codex)
	}

	// Unconfigured presets are still listed, with null activity.
	partial := integrations.NewActivity([]string{"claude-code"})
	partial.Record("claude-code", "error", fixedNow)
	h = newIntegrationHandler(t, partial, map[string]string{"claude-code": integrationToken("claude-code")})
	rec = do(t, h, http.MethodGet, "/api/v1/integrations", testToken)
	if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode statuses: %v", err)
	}
	for _, row := range list.Items {
		if row.ID == "claude-code" {
			if !row.Configured || row.LastOutcome == nil || *row.LastOutcome != "error" {
				t.Errorf("configured claude row = %+v", row)
			}
			continue
		}
		if row.Configured || row.LastSeenAt != nil || row.LastOutcome != nil {
			t.Errorf("unconfigured row %s = %+v, want null activity", row.ID, row)
		}
	}
}

// TestIntegrationWrite pins every writer status and the successful 204
// readback. All tokens and bodies are synthetic local fixtures.
func TestIntegrationWrite(t *testing.T) {
	successBody := `{"version":1,"outcome":"ok"}`

	cases := []struct {
		name        string
		source      string
		token       string
		contentType string
		body        string
		configured  []string
		wantStatus  int
		wantCode    string
	}{
		{name: "missing credential", source: "claude-code", contentType: "application/json", body: successBody, configured: presetIDs(), wantStatus: 401, wantCode: "unauthorized"},
		{name: "wrong credential", source: "claude-code", token: "not-the-token", contentType: "application/json", body: successBody, configured: presetIDs(), wantStatus: 401, wantCode: "unauthorized"},
		{name: "management bearer is not a producer credential", source: "claude-code", token: testToken, contentType: "application/json", body: successBody, configured: presetIDs(), wantStatus: 401, wantCode: "unauthorized"},
		{name: "cross-source credential", source: "codex", token: integrationToken("claude-code"), contentType: "application/json", body: successBody, configured: presetIDs(), wantStatus: 401, wantCode: "unauthorized"},
		{name: "unknown source is 404", source: "not-a-preset", token: integrationToken("claude-code"), contentType: "application/json", body: successBody, configured: presetIDs(), wantStatus: 404, wantCode: "not_found"},
		{name: "unconfigured source is 404", source: "codex", token: integrationToken("codex"), contentType: "application/json", body: successBody, configured: []string{"claude-code"}, wantStatus: 404, wantCode: "not_found"},
		{name: "missing content type", source: "claude-code", token: integrationToken("claude-code"), body: successBody, configured: presetIDs(), wantStatus: 415, wantCode: "unsupported_media_type"},
		{name: "wrong content type", source: "claude-code", token: integrationToken("claude-code"), contentType: "text/plain", body: successBody, configured: presetIDs(), wantStatus: 415, wantCode: "unsupported_media_type"},
		{name: "oversized body", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: successBody + strings.Repeat(" ", 1100), configured: presetIDs(), wantStatus: 413, wantCode: "request_too_large"},
		{name: "empty body", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: "", configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "malformed json", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `{"version":1`, configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "non-object json", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `[1]`, configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "extra field", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `{"version":1,"outcome":"ok","message":"do not store"}`, configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "duplicate field", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `{"version":1,"version":1,"outcome":"ok"}`, configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "invalid version zero", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `{"version":0,"outcome":"ok"}`, configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "invalid version string", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `{"version":"1","outcome":"ok"}`, configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "invalid outcome", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `{"version":1,"outcome":"warning"}`, configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "null outcome", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `{"version":1,"outcome":null}`, configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "trailing value", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `{"version":1,"outcome":"ok"}{}`, configured: presetIDs(), wantStatus: 400, wantCode: "invalid_request"},
		{name: "success", source: "claude-code", token: integrationToken("claude-code"), contentType: "application/json", body: `{"version":1,"outcome":"error"}`, configured: presetIDs(), wantStatus: 204},
		{name: "success with charset parameter", source: "codex", token: integrationToken("codex"), contentType: "application/json; charset=utf-8", body: successBody, configured: presetIDs(), wantStatus: 204},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			creds := integrationCredentials()
			activity := integrations.NewActivity(tc.configured)
			h := newIntegrationHandler(t, activity, creds)
			rec := postIntegration(t, h, tc.source, tc.token, tc.contentType, tc.body)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d (body %q)", rec.Code, tc.wantStatus, rec.Body.String())
			}
			if tc.wantStatus == http.StatusNoContent {
				if rec.Body.Len() != 0 {
					t.Errorf("204 body = %q, want empty", rec.Body.String())
				}
				if got := rec.Header().Get("Cache-Control"); got != "no-store" {
					t.Errorf("Cache-Control = %q, want no-store", got)
				}
				return
			}
			env := decodeError(t, rec)
			if env.Error.Code != tc.wantCode {
				t.Errorf("error code = %q, want %q", env.Error.Code, tc.wantCode)
			}
			if strings.Contains(rec.Body.String(), tc.token) && tc.token != "" {
				t.Errorf("response echoed the credential")
			}
			// No rejected request may create activity.
			for _, row := range activity.List() {
				if row.LastSeenAt != nil || row.LastOutcome != nil {
					t.Errorf("rejected request recorded activity on %s: %+v", row.ID, row)
				}
			}
		})
	}

	t.Run("management bearer rejected even on a hash collision", func(t *testing.T) {
		activity := integrations.NewActivity([]string{"claude-code"})
		h := newTestHandler(t, &fakeQueries{}, func(d *Deps) {
			d.Integrations = activity
			d.IntegrationTokens = map[string][sha256.Size]byte{
				"claude-code": sha256.Sum256([]byte(testToken)),
			}
		})
		rec := postIntegration(t, h, "claude-code", testToken, "application/json", successBody)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("management token status = %d, want 401", rec.Code)
		}
	})

	t.Run("accepted event readback", func(t *testing.T) {
		activity := integrations.NewActivity(presetIDs())
		h := newIntegrationHandler(t, activity, integrationCredentials())
		rec := postIntegration(t, h, "codex", integrationToken("codex"), "application/json", `{"version":1,"outcome":"error"}`)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want 204 (body %q)", rec.Code, rec.Body.String())
		}
		rec = do(t, h, http.MethodGet, "/api/v1/integrations", testToken)
		var list struct {
			Items []integrations.Status `json:"items"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &list); err != nil {
			t.Fatalf("decode: %v", err)
		}
		row := findIntegration(t, list.Items, "codex")
		if row.LastOutcome == nil || *row.LastOutcome != "error" {
			t.Fatalf("last_outcome = %v, want error", row.LastOutcome)
		}
		if row.LastSeenAt == nil || !row.LastSeenAt.Equal(fixedNow) {
			t.Fatalf("last_seen_at = %v, want %s", row.LastSeenAt, fixedNow)
		}
	})

	t.Run("invalid input keeps existing activity", func(t *testing.T) {
		now := fixedNow
		activity := integrations.NewActivity(presetIDs())
		creds := integrationCredentials()
		h := newTestHandler(t, &fakeQueries{}, func(d *Deps) {
			d.Integrations = activity
			d.IntegrationTokens = tokenHashes(creds)
			d.Now = func() time.Time { return now }
		})
		rec := postIntegration(t, h, "claude-code", integrationToken("claude-code"), "application/json", `{"version":1,"outcome":"ok"}`)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("seed status = %d", rec.Code)
		}
		now = fixedNow.Add(time.Hour)
		for _, body := range []string{`{"version":2,"outcome":"ok"}`, `{"version":1,"outcome":"ok","x":1}`, `{"version":1,"outcome":"ok"} {}`} {
			if rec := postIntegration(t, h, "claude-code", integrationToken("claude-code"), "application/json", body); rec.Code != http.StatusBadRequest {
				t.Fatalf("invalid body %q: status = %d, want 400", body, rec.Code)
			}
		}
		row := findIntegration(t, activity.List(), "claude-code")
		if row.LastSeenAt == nil || !row.LastSeenAt.Equal(fixedNow) || row.LastOutcome == nil || *row.LastOutcome != "ok" {
			t.Fatalf("activity changed after invalid input: %+v", row)
		}
	})

	t.Run("writer disabled without producer credentials", func(t *testing.T) {
		h := newIntegrationHandler(t, integrations.NewActivity(nil), nil)
		rec := postIntegration(t, h, "claude-code", "any-token", "application/json", successBody)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("disabled writer status = %d, want 404", rec.Code)
		}
		if env := decodeError(t, rec); env.Error.Code != "not_found" {
			t.Fatalf("disabled writer code = %q, want not_found", env.Error.Code)
		}
		rec = do(t, h, http.MethodGet, "/api/v1/integrations", testToken)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET with writer disabled = %d, want 200", rec.Code)
		}
	})

	t.Run("request body is bounded before parsing", func(t *testing.T) {
		h := newIntegrationHandler(t, integrations.NewActivity(presetIDs()), integrationCredentials())
		huge := strings.Repeat("A", 4096)
		rec := postIntegration(t, h, "claude-code", integrationToken("claude-code"), "application/json", `{"junk":"`+huge+`"}`)
		if rec.Code != http.StatusRequestEntityTooLarge {
			t.Fatalf("huge body status = %d, want 413", rec.Code)
		}
	})
}

// presetIDs returns every catalog ID in display order.
func presetIDs() []string {
	ids := make([]string, 0, len(integrations.Catalog()))
	for _, p := range integrations.Catalog() {
		ids = append(ids, p.ID)
	}
	return ids
}

func findIntegration(t *testing.T, rows []integrations.Status, id string) integrations.Status {
	t.Helper()
	for _, row := range rows {
		if row.ID == id {
			return row
		}
	}
	t.Fatalf("integration row %q not found", id)
	return integrations.Status{}
}
