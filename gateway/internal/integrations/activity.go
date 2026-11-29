package integrations

import (
	"sync"
	"time"
)

// Status is one catalog row of the connector activity read model. Activity
// is null until an accepted event arrives, and null again for sources that
// are not configured.
type Status struct {
	ID          string     `json:"id"`
	Label       string     `json:"label"`
	Configured  bool       `json:"configured"`
	LastSeenAt  *time.Time `json:"last_seen_at"`
	LastOutcome *string    `json:"last_outcome"`
}

// observation is the latest accepted report for one source. Nothing else is
// retained: no messages, event bodies, history or task linkage.
type observation struct {
	seenAt  time.Time
	outcome string
}

// Activity is a bounded, process-local snapshot. It stores at most one
// observation per catalog source, so its size cannot grow with traffic.
type Activity struct {
	mu         sync.Mutex
	configured map[string]struct{}
	latest     map[string]observation
}

// NewActivity returns an empty snapshot. Only catalog IDs can be configured;
// unknown IDs are ignored so a hand-built caller cannot widen the map.
func NewActivity(configured []string) *Activity {
	set := make(map[string]struct{}, len(configured))
	for _, id := range configured {
		if Known(id) {
			set[id] = struct{}{}
		}
	}
	return &Activity{
		configured: set,
		latest:     make(map[string]observation, len(set)),
	}
}

// Configured reports whether one catalog source is enabled for writes.
func (a *Activity) Configured(id string) bool {
	if a == nil {
		return false
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	_, ok := a.configured[id]
	return ok
}

// Record stores the latest accepted observation for one configured source.
// Invalid IDs and outcomes are ignored: HTTP validation happens before this
// call, and this guard keeps the store's own contract narrow.
func (a *Activity) Record(id, outcome string, now time.Time) {
	if a == nil || !Known(id) || (outcome != "ok" && outcome != "error") {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if _, ok := a.configured[id]; !ok {
		return
	}
	a.latest[id] = observation{seenAt: now.UTC(), outcome: outcome}
}

// List builds every catalog row in stable display order. Each call returns
// fresh values, including fresh timestamp/outcome pointers, so a caller can
// never alias the shared snapshot.
func (a *Activity) List() []Status {
	presets := Catalog()
	out := make([]Status, 0, len(presets))
	if a == nil {
		for _, p := range presets {
			out = append(out, Status{ID: p.ID, Label: p.Label})
		}
		return out
	}

	a.mu.Lock()
	defer a.mu.Unlock()
	for _, p := range presets {
		_, configured := a.configured[p.ID]
		row := Status{ID: p.ID, Label: p.Label, Configured: configured}
		if obs, ok := a.latest[p.ID]; ok && configured {
			seenAt := obs.seenAt
			outcome := obs.outcome
			row.LastSeenAt = &seenAt
			row.LastOutcome = &outcome
		}
		out = append(out, row)
	}
	return out
}
