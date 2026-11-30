package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

var goJakTopics = []string{
	"โครงและแขนยก", "ล้อเลื่อน", "ลูกกลิ้งรองยาง", "แป้นเหยียบ",
	"ระบบยก–ลด", "ระบบล็อก/คันปลด", "การรั่วซึม (ไฮดรอลิก)", "ความสะอาดและป้ายพิกัด",
}

const goJakDeviceCount = 8

type goJakDevice struct {
	Number int    `json:"number"`
	Code   string `json:"code"`
	Name   string `json:"name"`
}

func goJakDevices() []goJakDevice {
	devices := make([]goJakDevice, 0, goJakDeviceCount)
	for number := 1; number <= goJakDeviceCount; number++ {
		code := fmt.Sprintf("GOJAK-%02d", number)
		devices = append(devices, goJakDevice{number, code, "GoJak ตัวที่ " + fmt.Sprintf("%02d", number)})
	}
	return devices
}

type GoJakCheck struct {
	Date      string   `json:"date" bson:"date"`
	Set       int      `json:"set" bson:"set"`
	Unit      string   `json:"unit" bson:"unit"`
	Inspector string   `json:"inspector" bson:"inspector"`
	Note      string   `json:"note" bson:"note"`
	Hydraulic *bool    `json:"hydraulic" bson:"hydraulic"`
	Results   []string `json:"results" bson:"results"`
}

type goJakRecord struct {
	ID         string `json:"id" bson:"_id"`
	GoJakCheck `bson:",inline"`
	Work       *ExtraIssue `json:"work,omitempty" bson:"work,omitempty"`
}

var goJakCol *mongo.Collection
var goJakMu sync.Mutex
var goJakFile = "/tmp/jpark-gojak.json"

var errGoJakConflict = errors.New("มีผลตรวจของรหัสนี้ในชุดและวันที่เลือกแล้ว")

func initGoJak() {
	if useMongo && mongoClient != nil {
		goJakCol = mongoClient.Database("jpark_store").Collection("gojak_checks")
	}
}

func readLocalGoJak() ([]goJakRecord, error) {
	rows := []goJakRecord{}
	data, err := os.ReadFile(goJakFile)
	if errors.Is(err, os.ErrNotExist) {
		return rows, nil
	}
	if err != nil {
		return nil, err
	}
	err = json.Unmarshal(data, &rows)
	return rows, err
}

func writeLocalGoJak(rows []goJakRecord) error {
	f, err := os.CreateTemp(filepath.Dir(goJakFile), "jpark-gojak-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(rows)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), goJakFile)
}

func listGoJak(ctx context.Context, month string, issuesOnly bool) ([]goJakRecord, error) {
	rows := []goJakRecord{}
	if goJakCol != nil {
		filter := bson.M{}
		if month != "" {
			filter["date"] = bson.M{"$gte": month + "-01", "$lte": month + "-31"}
		}
		if issuesOnly {
			filter["work"] = bson.M{"$exists": true}
		}
		cur, err := goJakCol.Find(ctx, filter)
		if err != nil {
			return nil, err
		}
		defer cur.Close(ctx)
		if err := cur.All(ctx, &rows); err != nil {
			return nil, err
		}
	} else {
		all, err := readLocalGoJak()
		if err != nil {
			return nil, err
		}
		for _, row := range all {
			if strings.HasPrefix(row.Date, month) && (!issuesOnly || row.Work != nil) {
				rows = append(rows, row)
			}
		}
	}
	sort.Slice(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if a.Date != b.Date {
			return a.Date > b.Date
		}
		if a.Set != b.Set {
			return a.Set < b.Set
		}
		return a.Unit < b.Unit
	})
	return rows, nil
}

func makeGoJakRecord(check GoJakCheck) (goJakRecord, error) {
	check.Unit = strings.Join(strings.Fields(check.Unit), " ")
	check.Inspector = strings.TrimSpace(check.Inspector)
	check.Note = strings.TrimSpace(check.Note)
	_, dateErr := time.Parse("2006-01-02", check.Date)
	if dateErr != nil || len(check.Date) != 10 || check.Set < 1 || check.Set > goJakDeviceCount ||
		check.Unit == "" || utf8.RuneCountInString(check.Unit) > 40 ||
		check.Inspector == "" || utf8.RuneCountInString(check.Inspector) > 400 ||
		len(check.Note) > 1500 || check.Hydraulic == nil || len(check.Results) != len(goJakTopics) {
		return goJakRecord{}, errors.New("กรุณาตรวจสอบวันที่ ชุด รหัสตัวอุปกรณ์ ผู้ตรวจ ประเภท และผลตรวจทั้ง 8 หัวข้อ")
	}
	failed := []string{}
	for i, result := range check.Results {
		if i == 6 && !*check.Hydraulic {
			check.Results[i] = "untested"
			continue
		}
		switch result {
		case "normal", "untested":
		case "broken":
			failed = append(failed, goJakTopics[i])
		default:
			return goJakRecord{}, errors.New("ผลตรวจไม่ถูกต้อง")
		}
	}
	key := fmt.Sprintf("%s/%d/%s", check.Date, check.Set, strings.ToLower(check.Unit))
	id := fmt.Sprintf("GOJAK-%x", sha256.Sum256([]byte(key)))
	record := goJakRecord{ID: id, GoJakCheck: check}
	if len(failed) != 0 {
		now := time.Now().Format(time.RFC3339)
		record.Work = &ExtraIssue{
			ID: id, Source: "GoJak", Title: fmt.Sprintf("GoJak %s • ชำรุด–งดใช้", check.Unit),
			Location: fmt.Sprintf("GoJak ตัวที่ %02d", check.Set), Status: "รอดำเนินการ",
			CreatedAt: now, UpdatedAt: now, InspectionDate: check.Date, InspectionUnit: check.Unit,
			InspectionDetail: fmt.Sprintf("ผู้ตรวจ %s • %s", check.Inspector, strings.Join(failed, ", ")),
			InspectionNote:   check.Note,
		}
	}
	return record, nil
}

func saveGoJak(ctx context.Context, record goJakRecord) error {
	var existing goJakRecord
	if goJakCol != nil {
		_, err := goJakCol.InsertOne(ctx, record)
		if !mongo.IsDuplicateKeyError(err) {
			return err
		}
		if err := goJakCol.FindOne(ctx, bson.M{"_id": record.ID}).Decode(&existing); err != nil {
			return err
		}
	} else {
		goJakMu.Lock()
		defer goJakMu.Unlock()
		rows, err := readLocalGoJak()
		if err != nil {
			return err
		}
		for _, row := range rows {
			if row.ID == record.ID {
				existing = row
				break
			}
		}
		if existing.ID == "" {
			return writeLocalGoJak(append(rows, record))
		}
	}
	if reflect.DeepEqual(existing.GoJakCheck, record.GoJakCheck) {
		return nil
	}
	return errGoJakConflict
}

func updateGoJakIssue(ctx context.Context, id, status, assignee, note string) (bool, error) {
	now := time.Now().Format(time.RFC3339)
	if goJakCol != nil {
		result, err := goJakCol.UpdateOne(ctx, bson.M{"_id": id, "work": bson.M{"$exists": true}}, bson.M{"$set": bson.M{
			"work.status": status, "work.assignee": assignee, "work.note": note, "work.updatedAt": now,
		}})
		return err == nil && result.MatchedCount > 0, err
	}
	goJakMu.Lock()
	defer goJakMu.Unlock()
	rows, err := readLocalGoJak()
	if err != nil {
		return false, err
	}
	for _, row := range rows {
		if row.ID == id && row.Work != nil {
			row.Work.Status, row.Work.Assignee, row.Work.Note, row.Work.UpdatedAt = status, assignee, note, now
			return true, writeLocalGoJak(rows)
		}
	}
	return false, nil
}

func goJakHandler(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	switch r.Method {
	case http.MethodGet:
		month := r.URL.Query().Get("month")
		if month == "" {
			month = time.Now().In(time.FixedZone("ICT", 7*3600)).Format("2006-01")
		}
		if _, err := time.Parse("2006-01", month); err != nil {
			http.Error(w, "เดือนรายงานไม่ถูกต้อง", http.StatusBadRequest)
			return
		}
		rows, err := listGoJak(ctx, month, false)
		if err != nil {
			http.Error(w, "โหลดผลตรวจ GoJak ไม่สำเร็จ", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"topics": goJakTopics, "devices": goJakDevices(), "records": rows, "durable": goJakCol != nil,
		})
	case http.MethodPost:
		var check GoJakCheck
		r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
		if json.NewDecoder(r.Body).Decode(&check) != nil {
			http.Error(w, "ข้อมูลผลตรวจไม่ถูกต้อง", http.StatusBadRequest)
			return
		}
		record, err := makeGoJakRecord(check)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		if err := saveGoJak(ctx, record); err != nil {
			if errors.Is(err, errGoJakConflict) {
				http.Error(w, err.Error(), http.StatusConflict)
			} else {
				http.Error(w, "บันทึกผลตรวจ GoJak ไม่สำเร็จ", http.StatusServiceUnavailable)
			}
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]bool{"issue": record.Work != nil})
	default:
		w.Header().Set("Allow", "GET, POST")
		http.Error(w, "method", http.StatusMethodNotAllowed)
	}
}

func deleteGoJakRecord(ctx context.Context, id, month string) (bool, error) {
	if goJakCol != nil {
		result, err := goJakCol.DeleteOne(ctx, bson.M{
			"_id": id, "date": bson.M{"$gte": month + "-01", "$lte": month + "-31"},
		})
		return err == nil && result.DeletedCount == 1, err
	}
	goJakMu.Lock()
	defer goJakMu.Unlock()
	rows, err := readLocalGoJak()
	if err != nil {
		return false, err
	}
	for i, row := range rows {
		if row.ID == id && strings.HasPrefix(row.Date, month+"-") {
			return true, writeLocalGoJak(append(rows[:i], rows[i+1:]...))
		}
	}
	return false, nil
}

func deleteGoJakHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodDelete {
		w.Header().Set("Allow", http.MethodDelete)
		http.Error(w, "method", http.StatusMethodNotAllowed)
		return
	}
	month := r.URL.Query().Get("month")
	var body struct {
		ID string `json:"id"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	if _, err := time.Parse("2006-01", month); err != nil || json.NewDecoder(r.Body).Decode(&body) != nil || body.ID == "" {
		http.Error(w, "กรุณาระบุผลตรวจที่ต้องการลบ", http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	found, err := deleteGoJakRecord(ctx, body.ID, month)
	if err != nil {
		http.Error(w, "ลบผลตรวจ GoJak ไม่สำเร็จ", http.StatusServiceUnavailable)
		return
	}
	if !found {
		http.Error(w, "ไม่พบผลตรวจในเดือนที่เลือก", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(map[string]bool{"ok": true})
}
