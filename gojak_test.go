package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"go.mongodb.org/mongo-driver/v2/bson"
)

func TestGoJakCheckAndSharedIssue(t *testing.T) {
	if goJakCol != nil {
		t.Fatal("expected isolated file store")
	}
	oldFile := goJakFile
	goJakFile = filepath.Join(t.TempDir(), "gojak.json")
	t.Cleanup(func() { goJakFile = oldFile })

	payload := `{"date":"2026-11-27","set":2,"unit":" GOJAK-02 ","inspector":"ผู้ทดสอบ","hydraulic":false,"note":"รอเปลี่ยนล้อ","results":["normal","broken","normal","normal","normal","untested","broken","normal"]}`
	for i := 0; i < 2; i++ {
		w := httptest.NewRecorder()
		goJakHandler(w, httptest.NewRequest(http.MethodPost, "/api/gojak", strings.NewReader(payload)))
		if w.Code != 200 || !strings.Contains(w.Body.String(), `"issue":true`) {
			t.Fatalf("save/retry response %d %s", w.Code, w.Body.String())
		}
	}

	w := httptest.NewRecorder()
	goJakHandler(w, httptest.NewRequest(http.MethodPost, "/api/gojak", strings.NewReader(strings.Replace(payload, "รอเปลี่ยนล้อ", "แก้หมายเหตุ", 1))))
	if w.Code != http.StatusConflict {
		t.Fatalf("changed duplicate response %d %s", w.Code, w.Body.String())
	}

	request := httptest.NewRequest(http.MethodGet, "/api/gojak?month=2026-11", nil)
	w = httptest.NewRecorder()
	goJakHandler(w, request)
	var report struct{ Records []goJakRecord }
	if err := json.Unmarshal(w.Body.Bytes(), &report); err != nil || len(report.Records) != 1 {
		t.Fatalf("expected one check: %v %s", err, w.Body.String())
	}
	row := report.Records[0]
	if row.Results[6] != "untested" || row.Work == nil || !strings.Contains(row.Work.InspectionDetail, "ล้อเลื่อน") {
		t.Fatalf("invalid results: %+v", row)
	}

	encoded, err := bson.Marshal(row)
	if err != nil {
		t.Fatal(err)
	}
	var restored goJakRecord
	if err := bson.Unmarshal(encoded, &restored); err != nil || restored.Date != row.Date ||
		restored.Unit != row.Unit || restored.Work == nil || restored.Work.InspectionUnit != "GOJAK-02" {
		t.Fatalf("MongoDB serialization: %+v %v", restored, err)
	}

	w = httptest.NewRecorder()
	extraState(w, httptest.NewRequest(http.MethodGet, "/api/issues-extra/state", nil))
	if !strings.Contains(w.Body.String(), row.ID) {
		t.Fatalf("issue missing from the shared queue: %s", w.Body.String())
	}
	w = httptest.NewRecorder()
	body, _ := json.Marshal(map[string]string{"id": row.ID, "action": "update", "status": "ซ่อมเสร็จแล้ว", "assignee": "IT", "note": "เปลี่ยนล้อแล้ว"})
	extraAction(w, httptest.NewRequest(http.MethodPost, "/api/issues-extra/action", strings.NewReader(string(body))))
	if w.Code != 200 {
		t.Fatalf("update status %d %s", w.Code, w.Body.String())
	}
	rows, err := readLocalGoJak()
	if err != nil || len(rows) != 1 || rows[0].Work.Status != "ซ่อมเสร็จแล้ว" || rows[0].Note != "รอเปลี่ยนล้อ" {
		t.Fatalf("work update changed the inspection: %+v %v", rows, err)
	}

	w = httptest.NewRecorder()
	goJakHandler(w, httptest.NewRequest(http.MethodGet, "/api/gojak?month=2026-10", nil))
	if !strings.Contains(w.Body.String(), `"records":[]`) {
		t.Fatalf("previous month should be empty: %s", w.Body.String())
	}
	deleteBody, _ := json.Marshal(map[string]string{"id": row.ID})
	for _, test := range []struct {
		month  string
		status int
	}{{"2026-10", http.StatusNotFound}, {"2026-11", http.StatusOK}} {
		w = httptest.NewRecorder()
		deleteGoJakHandler(w, httptest.NewRequest(http.MethodDelete, "/api/gojak/delete?month="+test.month, strings.NewReader(string(deleteBody))))
		if w.Code != test.status {
			t.Fatalf("delete in %s: %d %s", test.month, w.Code, w.Body.String())
		}
	}
	w = httptest.NewRecorder()
	extraState(w, httptest.NewRequest(http.MethodGet, "/api/issues-extra/state", nil))
	if strings.Contains(w.Body.String(), row.ID) {
		t.Fatalf("deleted check retained its issue: %s", w.Body.String())
	}

}
