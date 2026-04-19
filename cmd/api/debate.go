package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/gorilla/websocket"
)

const debateMaxMsgLen = 4000

var debateUpgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

// ─── Hub: salas por versículo (bookId:chapter:verse) ───────────────────────

type debateHub struct {
	mu    sync.RWMutex
	rooms map[string]map[*debateClient]struct{}
}

func newDebateHub() *debateHub {
	return &debateHub{rooms: make(map[string]map[*debateClient]struct{})}
}

func debateRoomKey(bookID, chapter, verse int) string {
	return fmt.Sprintf("%d:%d:%d", bookID, chapter, verse)
}

func (h *debateHub) register(room string, c *debateClient) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.rooms[room] == nil {
		h.rooms[room] = make(map[*debateClient]struct{})
	}
	h.rooms[room][c] = struct{}{}
}

func (h *debateHub) unregister(room string, c *debateClient) {
	h.mu.Lock()
	defer h.mu.Unlock()
	m, ok := h.rooms[room]
	if !ok {
		return
	}
	if _, exists := m[c]; !exists {
		return
	}
	delete(m, c)
	if len(m) == 0 {
		delete(h.rooms, room)
	}
	close(c.send)
}

func (h *debateHub) broadcast(room string, payload []byte, except *debateClient) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	m, ok := h.rooms[room]
	if !ok {
		return
	}
	for client := range m {
		if client == except {
			continue
		}
		select {
		case client.send <- payload:
		default:
			log.Printf("debate: buffer lleno, omitiendo cliente en sala %s", room)
		}
	}
}

// ─── Cliente ───────────────────────────────────────────────────────────────

type debateClient struct {
	hub      *debateHub
	conn     *websocket.Conn
	send     chan []byte
	room     string
	username string
}

type debateInbound struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

type debateOutbound struct {
	Type     string `json:"type"`
	Username string `json:"username"`
	Text     string `json:"text"`
	Time     string `json:"time"`
	Error    string `json:"error,omitempty"`
}

func (c *debateClient) readPump() {
	defer func() {
		c.hub.unregister(c.room, c)
	}()
	c.conn.SetReadLimit(debateMaxMsgLen + 512)
	_ = c.conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	c.conn.SetPongHandler(func(string) error {
		_ = c.conn.SetReadDeadline(time.Now().Add(120 * time.Second))
		return nil
	})
	for {
		_, data, err := c.conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				log.Printf("debate websocket: %v", err)
			}
			break
		}
		var in debateInbound
		if err := json.Unmarshal(data, &in); err != nil {
			continue
		}
		if in.Type != "chat" {
			continue
		}
		text := strings.TrimSpace(in.Text)
		if text == "" || len(text) > debateMaxMsgLen {
			out, _ := json.Marshal(debateOutbound{Type: "error", Error: "mensaje inválido"})
			select {
			case c.send <- out:
			default:
			}
			continue
		}
		out, err := json.Marshal(debateOutbound{
			Type:     "chat",
			Username: c.username,
			Text:     text,
			Time:     time.Now().UTC().Format(time.RFC3339),
		})
		if err != nil {
			continue
		}
		// Eco al remitente
		select {
		case c.send <- out:
		default:
		}
		c.hub.broadcast(c.room, out, c)
	}
}

func (c *debateClient) writePump() {
	ticker := time.NewTicker(54 * time.Second)
	defer ticker.Stop()
	defer c.conn.Close()
	for {
		select {
		case msg, ok := <-c.send:
			_ = c.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if !ok {
				_ = c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			if err := c.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-ticker.C:
			_ = c.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

// ─── HTTP: upgrade ─────────────────────────────────────────────────────────

func parseJWTFromString(tokenStr string) (userID, username string, err error) {
	token, err := jwt.Parse(tokenStr, func(token *jwt.Token) (interface{}, error) {
		return jwtSecret, nil
	})
	if err != nil || !token.Valid {
		return "", "", err
	}
	claims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return "", "", errors.New("claims inválidos")
	}
	uid, ok := claims["sub"].(string)
	if !ok || uid == "" {
		return "", "", errors.New("sub ausente")
	}
	uname, _ := claims["username"].(string)
	return uid, uname, nil
}

func handleDebateWebSocket(hub *debateHub) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		tokenStr := r.URL.Query().Get("token")
		if tokenStr == "" {
			http.Error(w, "token requerido", http.StatusUnauthorized)
			return
		}
		userID, username, err := parseJWTFromString(tokenStr)
		if err != nil || userID == "" {
			http.Error(w, "token inválido", http.StatusUnauthorized)
			return
		}
		if username == "" {
			_ = db.QueryRow(r.Context(),
				`SELECT username FROM users WHERE id = $1`, userID).Scan(&username)
		}

		bookID, err := strconv.Atoi(r.URL.Query().Get("book_id"))
		if err != nil || bookID < 1 {
			http.Error(w, "book_id inválido", http.StatusBadRequest)
			return
		}
		chapter, err := strconv.Atoi(r.URL.Query().Get("chapter"))
		if err != nil || chapter < 1 {
			http.Error(w, "chapter inválido", http.StatusBadRequest)
			return
		}
		verse, err := strconv.Atoi(r.URL.Query().Get("verse"))
		if err != nil || verse < 1 {
			http.Error(w, "verse inválido", http.StatusBadRequest)
			return
		}

		conn, err := debateUpgrader.Upgrade(w, r, nil)
		if err != nil {
			log.Printf("debate upgrade: %v", err)
			return
		}

		room := debateRoomKey(bookID, chapter, verse)
		client := &debateClient{
			hub:      hub,
			conn:     conn,
			send:     make(chan []byte, 256),
			room:     room,
			username: username,
		}
		hub.register(room, client)

		go client.writePump()
		client.readPump()
	}
}
