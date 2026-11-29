package integrations

import (
	"sync"
	"testing"
	"time"
)

var activityNow = time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)

// TestActivitySnapshot pins the bounded in-memory activity contract: rows
// follow the catalog, the latest accepted observation wins, unconfigured or
// untouched rows stay null, and returned values never alias shared state.
func TestActivitySnapshot(t *testing.T) {
	ids := make([]string, 0, len(Catalog()))
	for _, p := range Catalog() {
		ids = append(ids, p.ID)
	}
	a := NewActivity(ids)

	initial := a.List()
	if len(initial) != len(Catalog()) {
		t.Fatalf("List() returned %d rows, want %d", len(initial), len(Catalog()))
	}
	for i, row := range initial {
		preset := Catalog()[i]
		if row.ID != preset.ID || row.Label != preset.Label {
			t.Errorf("row %d = %+v, want id=%q label=%q", i, row, preset.ID, preset.Label)
		}
		if !row.Configured {
			t.Errorf("row %s: configured=false, want true", row.ID)
		}
		if row.LastSeenAt != nil || row.LastOutcome != nil {
			t.Errorf("row %s: activity = %v/%v, want null/null", row.ID, row.LastSeenAt, row.LastOutcome)
		}
	}

	first := activityNow
	a.Record("claude-code", "ok", first)
	rows := a.List()
	row := findStatus(t, rows, "claude-code")
	if row.LastSeenAt == nil || !row.LastSeenAt.Equal(first) {
		t.Fatalf("last_seen_at = %v, want %s", row.LastSeenAt, first)
	}
	if row.LastSeenAt.Location() != time.UTC {
		t.Errorf("last_seen_at location = %s, want UTC", row.LastSeenAt.Location())
	}
	if row.LastOutcome == nil || *row.LastOutcome != "ok" {
		t.Fatalf("last_outcome = %v, want ok", row.LastOutcome)
	}
	if other := findStatus(t, rows, "codex"); other.LastSeenAt != nil || other.LastOutcome != nil {
		t.Errorf("untouched codex row has activity: %+v", other)
	}

	second := first.Add(5 * time.Minute)
	a.Record("claude-code", "error", second)
	rows = a.List()
	row = findStatus(t, rows, "claude-code")
	if row.LastSeenAt == nil || !row.LastSeenAt.Equal(second) {
		t.Fatalf("last_seen_at = %v, want replacement %s", row.LastSeenAt, second)
	}
	if row.LastOutcome == nil || *row.LastOutcome != "error" {
		t.Fatalf("last_outcome = %v, want error", row.LastOutcome)
	}

	// Mutating a returned row must not corrupt the snapshot.
	*row.LastSeenAt = row.LastSeenAt.Add(time.Hour)
	*row.LastOutcome = "mutated"
	again := findStatus(t, a.List(), "claude-code")
	if !again.LastSeenAt.Equal(second) || *again.LastOutcome != "error" {
		t.Fatalf("returned copy aliases shared state: %+v", again)
	}

	// A known but unconfigured source never appears as activity.
	partial := NewActivity([]string{"claude-code"})
	partial.Record("codex", "ok", first)
	if got := findStatus(t, partial.List(), "codex"); got.LastSeenAt != nil || got.LastOutcome != nil {
		t.Fatalf("unconfigured codex row has activity: %+v", got)
	}
}

// TestActivitySnapshotConcurrent exercises concurrent reads and writes; the
// suite runs with -race so aliasing or a missing lock fails here.
func TestActivitySnapshotConcurrent(t *testing.T) {
	a := NewActivity([]string{"claude-code", "codex"})
	var wg sync.WaitGroup
	stop := make(chan struct{})
	for _, id := range []string{"claude-code", "codex"} {
		id := id
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := 0; i < 500; i++ {
				outcome := "ok"
				if i%2 == 0 {
					outcome = "error"
				}
				a.Record(id, outcome, activityNow.Add(time.Duration(i)*time.Second))
			}
		}()
	}
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				select {
				case <-stop:
					return
				default:
					for _, row := range a.List() {
						if row.LastOutcome != nil && *row.LastOutcome != "ok" && *row.LastOutcome != "error" {
							t.Errorf("invalid outcome %q", *row.LastOutcome)
							return
						}
					}
				}
			}
		}()
	}
	wg.Add(2)
	go func() {
		defer wg.Done()
		for i := 0; i < 500; i++ {
			a.Record("claude-code", "ok", activityNow)
		}
	}()
	go func() {
		defer wg.Done()
		for i := 0; i < 500; i++ {
			a.Record("codex", "error", activityNow)
		}
	}()

	// Let the writers finish, then stop the readers.
	done := make(chan struct{})
	go func() { wg.Wait(); close(done) }()
	time.Sleep(10 * time.Millisecond)
	close(stop)
	<-done
}

func findStatus(t *testing.T, rows []Status, id string) Status {
	t.Helper()
	for _, row := range rows {
		if row.ID == id {
			return row
		}
	}
	t.Fatalf("row %q not found", id)
	return Status{}
}
