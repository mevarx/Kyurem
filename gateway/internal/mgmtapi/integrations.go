package mgmtapi

import (
	"bytes"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"

	"github.com/kyurem-project/kyurem/gateway/internal/integrations"
)

// maxIntegrationEventBytes bounds a connector event body. The wire contract
// is a single small JSON object; anything larger is rejected before parsing.
const maxIntegrationEventBytes = 1024

// integrationsResponse is the /api/v1/integrations payload.
type integrationsResponse struct {
	Items []integrations.Status `json:"items"`
}

// handleIntegrationsList serves the catalog with the latest accepted
// activity. It always returns every preset in stable display order.
func (s *server) handleIntegrationsList(w http.ResponseWriter, r *http.Request) {
	items := s.deps.Integrations.List()
	if items == nil {
		items = []integrations.Status{}
	}
	writeJSON(w, http.StatusOK, integrationsResponse{Items: items})
}

// handleIntegrationWrite accepts one scoped connector event.
//
// The route is only mounted when writes are enabled. Within it the order is
// deliberate: unknown/disabled source is a 404 (the route does not exist for
// it), credentials are checked before the body is read, then media type,
// size and strict JSON. Only an accepted event mutates the activity store.
func (s *server) handleIntegrationWrite(w http.ResponseWriter, r *http.Request) {
	source := r.PathValue("source")
	want, configured := s.deps.IntegrationTokens[source]
	if !integrations.Known(source) || !configured || !s.deps.Integrations.Configured(source) {
		writeError(w, http.StatusNotFound, "not_found", "not found")
		return
	}
	if !s.integrationAuthorized(r, want) {
		w.Header().Set("WWW-Authenticate", `Bearer realm="kyurem-integration"`)
		writeError(w, http.StatusUnauthorized, "unauthorized", "missing or invalid bearer token")
		return
	}

	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "unsupported_media_type", "content type must be application/json")
		return
	}
	if r.ContentLength > maxIntegrationEventBytes {
		writeError(w, http.StatusRequestEntityTooLarge, "request_too_large", "event body must be at most 1024 bytes")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxIntegrationEventBytes))
	if err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			writeError(w, http.StatusRequestEntityTooLarge, "request_too_large", "event body must be at most 1024 bytes")
			return
		}
		writeError(w, http.StatusBadRequest, "invalid_request", "invalid integration event")
		return
	}
	event, err := decodeIntegrationEvent(raw)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "invalid integration event")
		return
	}

	s.deps.Integrations.Record(source, event.Outcome, s.deps.Now())
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

// integrationAuthorized compares the presented bearer token with the
// source's fixed-size token hash in constant time.
func (s *server) integrationAuthorized(r *http.Request, want [sha256.Size]byte) bool {
	token, ok := bearerToken(r)
	if !ok {
		return false
	}
	// The management credential is never a producer credential, even if a
	// hand-built configuration let the hashes collide. Config validation
	// already forbids it; this keeps the route contract true by itself.
	if s.deps.AuthToken != "" && subtle.ConstantTimeCompare([]byte(token), []byte(s.deps.AuthToken)) == 1 {
		return false
	}
	got := sha256.Sum256([]byte(token))
	return subtle.ConstantTimeCompare(got[:], want[:]) == 1
}

// integrationEvent is the complete wire object. Nothing else is accepted or
// stored.
type integrationEvent struct {
	Version int
	Outcome string
}

// decodeIntegrationEvent parses exactly one JSON object with exactly the
// keys version and outcome, rejecting duplicate keys, unknown keys, wrong
// value types, missing keys and trailing values.
func decodeIntegrationEvent(raw []byte) (integrationEvent, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	tok, err := dec.Token()
	if err != nil {
		return integrationEvent{}, err
	}
	if delim, ok := tok.(json.Delim); !ok || delim != '{' {
		return integrationEvent{}, errors.New("event must be a JSON object")
	}

	var event integrationEvent
	seenVersion, seenOutcome := false, false
	for dec.More() {
		keyTok, err := dec.Token()
		if err != nil {
			return integrationEvent{}, err
		}
		key, ok := keyTok.(string)
		if !ok {
			return integrationEvent{}, errors.New("invalid key")
		}
		switch key {
		case "version":
			if seenVersion {
				return integrationEvent{}, errors.New("duplicate version")
			}
			seenVersion = true
			if err := dec.Decode(&event.Version); err != nil {
				return integrationEvent{}, err
			}
		case "outcome":
			if seenOutcome {
				return integrationEvent{}, errors.New("duplicate outcome")
			}
			seenOutcome = true
			if err := dec.Decode(&event.Outcome); err != nil {
				return integrationEvent{}, err
			}
		default:
			return integrationEvent{}, errors.New("unknown field")
		}
	}
	tok, err = dec.Token()
	if err != nil {
		return integrationEvent{}, err
	}
	if delim, ok := tok.(json.Delim); !ok || delim != '}' {
		return integrationEvent{}, errors.New("unterminated object")
	}
	if _, err := dec.Token(); !errors.Is(err, io.EOF) {
		return integrationEvent{}, errors.New("trailing value")
	}
	if !seenVersion || !seenOutcome {
		return integrationEvent{}, errors.New("missing field")
	}
	if event.Version != 1 {
		return integrationEvent{}, errors.New("unsupported version")
	}
	if event.Outcome != "ok" && event.Outcome != "error" {
		return integrationEvent{}, errors.New("invalid outcome")
	}
	return event, nil
}
