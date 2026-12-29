package outbox

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"go.etcd.io/bbolt"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	// DefaultMaxOutboxCapacity caps the FIFO queue at 7 days of 5-minute windows (288 * 7).
	DefaultMaxOutboxCapacity = 2016

	outboxBucketName        = "outbox"
	metaBucketName          = "meta"
	cupsLastJobIDKey        = "cups_last_job_id"
	cupsAckedJobIDsKey      = "cups_acked_job_ids"
	cupsBaselineSeededKey   = "cups_baseline_seeded"
)

var (
	outboxBucket          = []byte(outboxBucketName)
	metaBucket            = []byte(metaBucketName)
	cupsMetaKey           = []byte(cupsLastJobIDKey)
	cupsAckedMetaKey      = []byte(cupsAckedJobIDsKey)
	cupsBaselineSeededKeyB = []byte(cupsBaselineSeededKey)
)

// CUPSState holds durable CUPS deduplication state persisted atomically in the meta bucket.
type CUPSState struct {
	BaselineSeeded bool
	AckedJobIDs    []string
	LastJobID      string
}

// OutboxStats summarizes current queue depth and oldest pending event timestamp for UC-06.
type OutboxStats struct {
	PendingCount    int
	OldestPendingAt *string
}

// BoltOutboxQueue implements ADR-08 write-ahead FIFO persistence backed by go.etcd.io/bbolt.
type BoltOutboxQueue struct {
	db          *bbolt.DB
	path        string
	maxCapacity int
}

// OpenBoltOutboxQueue opens or creates outbox.db with the required buckets.
func OpenBoltOutboxQueue(path string, maxCapacity int) (*BoltOutboxQueue, error) {
	if path == "" {
		return nil, errors.New("outbox db path must not be empty")
	}
	if maxCapacity <= 0 {
		maxCapacity = DefaultMaxOutboxCapacity
	}

	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("create outbox dir %q: %w", dir, err)
	}

	db, err := bbolt.Open(path, 0o600, &bbolt.Options{Timeout: 2 * time.Second})
	if err != nil {
		return nil, fmt.Errorf("open bbolt outbox %q: %w", path, err)
	}

	err = db.Update(func(tx *bbolt.Tx) error {
		if _, err := tx.CreateBucketIfNotExists(outboxBucket); err != nil {
			return fmt.Errorf("create bucket %q: %w", outboxBucketName, err)
		}
		if _, err := tx.CreateBucketIfNotExists(metaBucket); err != nil {
			return fmt.Errorf("create bucket %q: %w", metaBucketName, err)
		}
		return nil
	})
	if err != nil {
		_ = db.Close()
		return nil, err
	}

	return &BoltOutboxQueue{
		db:          db,
		path:        path,
		maxCapacity: maxCapacity,
	}, nil
}

// Path returns the filesystem path of the backing bbolt database file.
func (q *BoltOutboxQueue) Path() string {
	return q.path
}

// Append durably stores a frozen TelemetryEvent v1.0 snapshot, evicts the oldest entries
// if capacity is exceeded, and atomically updates the CUPS watermark (if non-empty).
func (q *BoltOutboxQueue) Append(event domain.TelemetryEvent, cupsWatermark string) error {
	payload, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("marshal telemetry event: %w", err)
	}

	return q.db.Update(func(tx *bbolt.Tx) error {
		b := tx.Bucket(outboxBucket)
		seq, err := b.NextSequence()
		if err != nil {
			return fmt.Errorf("next outbox sequence: %w", err)
		}

		var key [8]byte
		binary.BigEndian.PutUint64(key[:], seq)
		if err := b.Put(key[:], payload); err != nil {
			return fmt.Errorf("put outbox event: %w", err)
		}

		// b.Stats().KeyN reflects the committed count before in-flight mutations in this txn.
		// Because NextSequence() guarantees a brand-new key, the post-Put count is KeyN + 1.
		for excess := b.Stats().KeyN + 1 - q.maxCapacity; excess > 0; excess-- {
			k, _ := b.Cursor().First()
			if k == nil {
				break
			}
			if err := b.Delete(k); err != nil {
				return fmt.Errorf("evict oldest outbox event: %w", err)
			}
		}

		if cupsWatermark != "" {
			mb := tx.Bucket(metaBucket)
			if err := mb.Put(cupsMetaKey, []byte(cupsWatermark)); err != nil {
				return fmt.Errorf("update cups watermark: %w", err)
			}
		}

		return nil
	})
}

// PeekOldest returns the oldest queued event without deleting it.
// ok is false when the queue is empty.
func (q *BoltOutboxQueue) PeekOldest() (key uint64, event domain.TelemetryEvent, ok bool, err error) {
	err = q.db.View(func(tx *bbolt.Tx) error {
		b := tx.Bucket(outboxBucket)
		k, v := b.Cursor().First()
		if k == nil {
			return nil
		}
		if len(k) != 8 {
			return fmt.Errorf("corrupt outbox key length: %d", len(k))
		}
		key = binary.BigEndian.Uint64(k)
		if err := json.Unmarshal(v, &event); err != nil {
			return fmt.Errorf("unmarshal oldest outbox event: %w", err)
		}
		ok = true
		return nil
	})
	return key, event, ok, err
}

// AckOldest removes the queued event with the given sequence key after ACCEPTED / DUPLICATE_ACCEPTED.
func (q *BoltOutboxQueue) AckOldest(key uint64) error {
	var k [8]byte
	binary.BigEndian.PutUint64(k[:], key)
	return q.db.Update(func(tx *bbolt.Tx) error {
		return tx.Bucket(outboxBucket).Delete(k[:])
	})
}

// Stats returns the current queued event count and oldest pending eventTime in one read txn.
func (q *BoltOutboxQueue) Stats() (OutboxStats, error) {
	var stats OutboxStats
	err := q.db.View(func(tx *bbolt.Tx) error {
		b := tx.Bucket(outboxBucket)
		stats.PendingCount = b.Stats().KeyN
		if stats.PendingCount == 0 {
			return nil
		}
		k, v := b.Cursor().First()
		if k == nil {
			return nil
		}
		var header struct {
			EventTime string `json:"eventTime"`
		}
		if err := json.Unmarshal(v, &header); err != nil {
			return fmt.Errorf("unmarshal oldest outbox eventTime: %w", err)
		}
		if header.EventTime != "" {
			ts := header.EventTime
			stats.OldestPendingAt = &ts
		}
		return nil
	})
	return stats, err
}

// LastCUPSJobID returns the persisted CUPS job-ID watermark (empty string if unset).
func (q *BoltOutboxQueue) LastCUPSJobID() (string, error) {
	var val string
	err := q.db.View(func(tx *bbolt.Tx) error {
		raw := tx.Bucket(metaBucket).Get(cupsMetaKey)
		if raw != nil {
			val = string(raw)
		}
		return nil
	})
	return val, err
}

// CUPSState returns the durable CUPS baseline flag, acked job-ID set, and legacy max job-ID.
// For backward compatibility, a DB that already has cups_last_job_id (without cups_baseline_seeded)
// is treated as seeded so upgrades never replay historical jobs.
func (q *BoltOutboxQueue) CUPSState() (CUPSState, error) {
	var state CUPSState
	err := q.db.View(func(tx *bbolt.Tx) error {
		mb := tx.Bucket(metaBucket)
		if raw := mb.Get(cupsMetaKey); raw != nil {
			state.LastJobID = string(raw)
		}
		if raw := mb.Get(cupsBaselineSeededKeyB); raw != nil && string(raw) == "1" {
			state.BaselineSeeded = true
		} else if state.LastJobID != "" {
			state.BaselineSeeded = true
		}
		if raw := mb.Get(cupsAckedMetaKey); len(raw) > 0 {
			if err := json.Unmarshal(raw, &state.AckedJobIDs); err != nil {
				return fmt.Errorf("unmarshal cups acked job ids: %w", err)
			}
		}
		return nil
	})
	return state, err
}

// SaveCUPSState persists the durable CUPS deduplication state without enqueueing an event.
func (q *BoltOutboxQueue) SaveCUPSState(state CUPSState) error {
	return q.db.Update(func(tx *bbolt.Tx) error {
		return putCUPSState(tx.Bucket(metaBucket), state)
	})
}

// AppendWithCUPSState durably stores a frozen TelemetryEvent and atomically commits the
// updated CUPS deduplication state in the same bbolt transaction.
func (q *BoltOutboxQueue) AppendWithCUPSState(event domain.TelemetryEvent, state CUPSState) error {
	payload, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("marshal telemetry event: %w", err)
	}

	return q.db.Update(func(tx *bbolt.Tx) error {
		b := tx.Bucket(outboxBucket)
		seq, err := b.NextSequence()
		if err != nil {
			return fmt.Errorf("next outbox sequence: %w", err)
		}

		var key [8]byte
		binary.BigEndian.PutUint64(key[:], seq)
		if err := b.Put(key[:], payload); err != nil {
			return fmt.Errorf("put outbox event: %w", err)
		}

		for excess := b.Stats().KeyN + 1 - q.maxCapacity; excess > 0; excess-- {
			k, _ := b.Cursor().First()
			if k == nil {
				break
			}
			if err := b.Delete(k); err != nil {
				return fmt.Errorf("evict oldest outbox event: %w", err)
			}
		}

		return putCUPSState(tx.Bucket(metaBucket), state)
	})
}

func putCUPSState(mb *bbolt.Bucket, state CUPSState) error {
	if state.BaselineSeeded {
		if err := mb.Put(cupsBaselineSeededKeyB, []byte("1")); err != nil {
			return fmt.Errorf("update cups baseline seeded flag: %w", err)
		}
	}
	if state.LastJobID != "" {
		if err := mb.Put(cupsMetaKey, []byte(state.LastJobID)); err != nil {
			return fmt.Errorf("update cups watermark: %w", err)
		}
	}
	ids := state.AckedJobIDs
	if ids == nil {
		ids = []string{}
	}
	raw, err := json.Marshal(ids)
	if err != nil {
		return fmt.Errorf("marshal cups acked job ids: %w", err)
	}
	if err := mb.Put(cupsAckedMetaKey, raw); err != nil {
		return fmt.Errorf("update cups acked job ids: %w", err)
	}
	return nil
}

// Close flushes and closes the bbolt database cleanly.
func (q *BoltOutboxQueue) Close() error {
	if q.db == nil {
		return nil
	}
	return q.db.Close()
}
