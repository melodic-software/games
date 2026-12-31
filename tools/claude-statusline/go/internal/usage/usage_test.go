package usage

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/payload"
)

func ptr[T any](v T) *T { return &v }

func TestDocumentFollowsTheSchemaOfItsReader(t *testing.T) {
	snap := payload.Snapshot{SessionID: " s1 ", RateLimits: &payload.RateLimits{
		FiveHour: &payload.RateWindow{UsedPercentage: ptr(42.5), ResetsAt: ptr(int64(1798444800))},
		SevenDay: &payload.RateWindow{UsedPercentage: ptr(71.0)},
	}}
	now := time.Date(2026, 12, 28, 5, 0, 0, 0, time.UTC)
	const limits = `{"five_hour":{"used_percentage":42.5,"resets_at":"2026-12-28T08:00:00Z"},"seven_day":{"used_percentage":71}}`
	for name, tc := range map[string]struct{ email, account string }{
		"with an account":    {" user@example.test ", `"account":{"email":"user@example.test"},`},
		"without an account": {" ", ""},
	} {
		t.Run(name, func(t *testing.T) {
			record, ok := NewRecord(snap, tc.email, "/srv/home/.claude", now)
			if !ok {
				t.Fatal("no record")
			}
			want := `{"schema_version":1,"config_directory":"/srv/home/.claude","captured_at":"2026-12-28T05:00:00Z","session_id":"s1",` +
				tc.account + `"rate_limits":` + limits + "}\n"
			if string(record.Document) != want {
				t.Fatalf("got  %s\nwant %s", record.Document, want)
			}
			if record.Session != "s1" || string(record.Figures) != limits {
				t.Fatalf("session %q, figures %s", record.Session, record.Figures)
			}
		})
	}
}

func TestNoRecordWithoutFigures(t *testing.T) {
	for name, limits := range map[string]*payload.RateLimits{
		"absent":           nil,
		"no windows":       {},
		"window without %": {FiveHour: &payload.RateWindow{ResetsAt: ptr(int64(1798444800))}},
	} {
		t.Run(name, func(t *testing.T) {
			record, ok := NewRecord(payload.Snapshot{RateLimits: limits}, "", "/srv", time.Now())
			got := fmt.Sprintf("found=%t document=%s", ok, record.Document)
			if got != "found=false document=" {
				t.Fatalf("got %s", got)
			}
		})
	}
}

func TestDocumentEqualsTheExampleOfTheSchema(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "../schemas/usage.example.json"))
	if err != nil {
		t.Fatal(err)
	}
	record, _ := NewRecord(payload.Snapshot{SessionID: "s1", RateLimits: &payload.RateLimits{
		FiveHour: &payload.RateWindow{UsedPercentage: ptr(42.5), ResetsAt: ptr(int64(1798444800))},
		SevenDay: &payload.RateWindow{UsedPercentage: ptr(71.0)},
	}}, "user@example.test", "/srv/home/.claude", time.Date(2026, 12, 28, 5, 0, 0, 0, time.UTC))
	var want, got bytes.Buffer
	if err := json.Compact(&want, raw); err != nil {
		t.Fatal(err)
	}
	if err := json.Compact(&got, record.Document); err != nil {
		t.Fatal(err)
	}
	if got.String() != want.String() {
		t.Fatalf("got  %s\nwant %s", got.String(), want.String())
	}
}
