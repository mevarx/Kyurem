// Package integrations defines the built-in connector presets and the
// bounded, in-memory activity snapshot behind the opt-in sync API.
//
// It deliberately depends on nothing else from the gateway: the catalog is
// the single source of truth for source IDs and display order, and the
// activity snapshot must not drag in config, storage or HTTP concerns.
package integrations

// Preset is one supported connector source: a stable ID used in the API
// path and config keys, plus the human label shown by the dashboard.
type Preset struct {
	ID    string
	Label string
}

// presets is the ordered built-in catalog. Adding, removing or reordering
// an entry changes the public integration contract, so keep it deliberate.
var presets = [...]Preset{
	{ID: "claude-code", Label: "Claude Code"},
	{ID: "codex", Label: "Codex"},
	{ID: "hermes", Label: "Hermes"},
	{ID: "opencode", Label: "OpenCode"},
	{ID: "t3code", Label: "T3 Code"},
	{ID: "cursor", Label: "Cursor"},
	{ID: "devin", Label: "Devin"},
	{ID: "antigravity", Label: "Antigravity"},
	{ID: "omp", Label: "omp"},
	{ID: "pi", Label: "pi"},
}

// Catalog returns the supported presets in stable display order. The
// result is a copy: callers may sort or edit it without mutating the
// package catalog.
func Catalog() []Preset {
	out := make([]Preset, len(presets))
	copy(out, presets[:])
	return out
}

// Known reports whether id is an exact catalog member. IDs are
// case-sensitive by contract.
func Known(id string) bool {
	for i := range presets {
		if presets[i].ID == id {
			return true
		}
	}
	return false
}
