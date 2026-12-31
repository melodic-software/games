package usage

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/payload"
)

const schemaVersion = 1

type Record struct {
	Session  string
	Figures  []byte
	Document []byte
}

type document struct {
	SchemaVersion   int         `json:"schema_version"`
	ConfigDirectory string      `json:"config_directory"`
	CapturedAt      string      `json:"captured_at"`
	SessionID       string      `json:"session_id,omitempty"`
	Account         *accountDoc `json:"account,omitempty"`
	RateLimits      windowsDoc  `json:"rate_limits"`
}

type accountDoc struct {
	Email string `json:"email"`
}

type windowsDoc struct {
	FiveHour *windowDoc `json:"five_hour,omitempty"`
	SevenDay *windowDoc `json:"seven_day,omitempty"`
}

type windowDoc struct {
	UsedPercentage float64 `json:"used_percentage"`
	ResetsAt       *string `json:"resets_at,omitempty"`
}

func NewRecord(snap payload.Snapshot, email, configDirectory string, now time.Time) (Record, bool) {
	if snap.RateLimits == nil {
		return Record{}, false
	}
	limits := windowsDoc{FiveHour: toWindow(snap.RateLimits.FiveHour), SevenDay: toWindow(snap.RateLimits.SevenDay)}
	if limits.FiveHour == nil && limits.SevenDay == nil {
		return Record{}, false
	}
	doc := document{
		SchemaVersion:   schemaVersion,
		ConfigDirectory: configDirectory,
		CapturedAt:      now.UTC().Format(time.RFC3339Nano),
		SessionID:       strings.TrimSpace(snap.SessionID),
		RateLimits:      limits,
	}
	if trimmed := strings.TrimSpace(email); trimmed != "" {
		doc.Account = &accountDoc{Email: trimmed}
	}
	figures, err := json.Marshal(limits)
	if err != nil {
		return Record{}, false
	}
	encoded, err := json.Marshal(doc)
	if err != nil {
		return Record{}, false
	}
	return Record{Session: doc.SessionID, Figures: figures, Document: append(encoded, '\n')}, true
}

func toWindow(w *payload.RateWindow) *windowDoc {
	if w == nil || w.UsedPercentage == nil {
		return nil
	}
	out := &windowDoc{UsedPercentage: *w.UsedPercentage}
	if w.ResetsAt != nil && *w.ResetsAt > 0 {
		formatted := time.Unix(*w.ResetsAt, 0).UTC().Format(time.RFC3339)
		out.ResetsAt = &formatted
	}
	return out
}
