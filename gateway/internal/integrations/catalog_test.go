package integrations

import (
	"reflect"
	"testing"
)

// TestDefaultCatalog pins the ten built-in connector presets, their stable
// display order and the fact that callers cannot mutate the catalog.
func TestDefaultCatalog(t *testing.T) {
	want := []Preset{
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

	if got := Catalog(); !reflect.DeepEqual(got, want) {
		t.Fatalf("Catalog() = %#v, want %#v", got, want)
	}

	// A caller that mutates its copy must not change later results.
	got := Catalog()
	got[0].ID = "mutated"
	got[1].Label = "Mutated"
	got = append(got, Preset{ID: "extra", Label: "Extra"})
	if again := Catalog(); !reflect.DeepEqual(again, want) {
		t.Fatalf("Catalog() after caller mutation = %#v, want %#v", again, want)
	}

	for _, p := range want {
		if !Known(p.ID) {
			t.Errorf("Known(%q) = false, want true", p.ID)
		}
	}
	for _, id := range []string{"", "Claude Code", "CLAUDE-CODE", "claude", "unknown"} {
		if Known(id) {
			t.Errorf("Known(%q) = true, want false", id)
		}
	}
}
