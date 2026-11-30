package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"time"

	"go.mongodb.org/mongo-driver/v2/bson"
	"go.mongodb.org/mongo-driver/v2/mongo"
	"go.mongodb.org/mongo-driver/v2/mongo/options"
)

const maxSignatureBytes = 1 << 20

type reportSignature struct {
	Username string `bson:"_id"`
	MIME     string `bson:"mime"`
	Bytes    []byte `bson:"bytes"`
}

var reportSignatureCol *mongo.Collection

func initReportSignatures() {
	if memberCol != nil {
		reportSignatureCol = memberCol.Database().Collection("report_signatures")
	}
}

func signatureMIME(data []byte) (string, bool) {
	cfg, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > 2400 || cfg.Height > 2400 {
		return "", false
	}
	switch format {
	case "png":
		return "image/png", true
	case "jpeg":
		return "image/jpeg", true
	default:
		return "", false
	}
}

func reportSignatureHandler(w http.ResponseWriter, r *http.Request) {
	if reportSignatureCol == nil {
		http.Error(w, "ต้องเชื่อมฐานข้อมูลก่อนใช้ลายเซ็น", http.StatusServiceUnavailable)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	switch r.Method {
	case http.MethodGet, http.MethodHead:
		username := r.URL.Query().Get("user")
		if username != adminID() {
			err := memberCol.FindOne(ctx, bson.M{"_id": username, "active": true}).Err()
			if errors.Is(err, mongo.ErrNoDocuments) {
				http.NotFound(w, r)
				return
			}
			if err != nil {
				http.Error(w, "โหลดบัญชีไม่สำเร็จ", http.StatusServiceUnavailable)
				return
			}
		}
		var signature reportSignature
		err := reportSignatureCol.FindOne(ctx, bson.M{"_id": username}).Decode(&signature)
		if errors.Is(err, mongo.ErrNoDocuments) {
			http.NotFound(w, r)
			return
		}
		if err != nil {
			http.Error(w, "โหลดลายเซ็นไม่สำเร็จ", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", signature.MIME)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Method == http.MethodGet {
			_, _ = w.Write(signature.Bytes)
		}
	case http.MethodPut, http.MethodDelete:
		actor, ok := currentMember(r)
		if !ok {
			http.Error(w, "กรุณาเข้าสู่ระบบ", http.StatusUnauthorized)
			return
		}
		filter := bson.M{"_id": actor.Username}
		var err error
		if r.Method == http.MethodDelete {
			_, err = reportSignatureCol.DeleteOne(ctx, filter)
		} else {
			data, readErr := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSignatureBytes))
			if readErr != nil {
				http.Error(w, "อ่านรูปไม่ได้หรือรูปมีขนาดเกิน 1 MB", http.StatusBadRequest)
				return
			}
			mimeType, valid := signatureMIME(data)
			if !valid {
				http.Error(w, "ใช้รูป PNG หรือ JPG ขนาดไม่เกิน 2,400 พิกเซลต่อด้าน", http.StatusBadRequest)
				return
			}
			_, err = reportSignatureCol.ReplaceOne(ctx, filter, reportSignature{actor.Username, mimeType, data}, options.Replace().SetUpsert(true))
		}
		if err != nil {
			http.Error(w, "บันทึกการเปลี่ยนแปลงไม่สำเร็จ", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	default:
		w.Header().Set("Allow", "GET, HEAD, PUT, DELETE")
		http.Error(w, "method", http.StatusMethodNotAllowed)
	}
}

func reportSignersHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method", http.StatusMethodNotAllowed)
		return
	}
	if memberCol == nil {
		http.Error(w, "โหลดรายชื่อสมาชิกไม่สำเร็จ", http.StatusServiceUnavailable)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	accounts := []MemberAccount{rootMember()}
	cur, err := memberCol.Find(ctx, bson.M{"active": true}, options.Find().SetProjection(bson.M{"name": 1, "role": 1}).SetSort(bson.D{{Key: "name", Value: 1}, {Key: "_id", Value: 1}}))
	if err == nil {
		defer cur.Close(ctx)
		var members []MemberAccount
		err = cur.All(ctx, &members)
		accounts = append(accounts, members...)
	}
	if err != nil {
		http.Error(w, "โหลดรายชื่อสมาชิกไม่สำเร็จ", http.StatusServiceUnavailable)
		return
	}
	type signer struct {
		Username string `json:"username"`
		Name     string `json:"name"`
		Role     string `json:"role"`
	}
	list := make([]signer, 0, len(accounts))
	for _, a := range accounts {
		list = append(list, signer{a.Username, a.Name, a.Role})
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	_ = json.NewEncoder(w).Encode(list)
}
