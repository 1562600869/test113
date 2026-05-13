#!/usr/bin/env python3
import http.server
import socketserver
import sqlite3
import json
import re
import os
import urllib.parse
from datetime import datetime

PORT = 8888
DB_PATH = 'knowledge_base.db'

def init_db():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    
    c.execute('''CREATE TABLE IF NOT EXISTS notes
                 (id INTEGER PRIMARY KEY AUTOINCREMENT,
                  title TEXT UNIQUE NOT NULL,
                  content TEXT NOT NULL,
                  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)''')
    
    c.execute('''CREATE TABLE IF NOT EXISTS tags
                 (id INTEGER PRIMARY KEY AUTOINCREMENT,
                  name TEXT UNIQUE NOT NULL)''')
    
    c.execute('''CREATE TABLE IF NOT EXISTS note_tags
                 (note_id INTEGER,
                  tag_id INTEGER,
                  FOREIGN KEY(note_id) REFERENCES notes(id),
                  FOREIGN KEY(tag_id) REFERENCES tags(id),
                  PRIMARY KEY(note_id, tag_id))''')
    
    c.execute('''CREATE TABLE IF NOT EXISTS note_versions
                 (id INTEGER PRIMARY KEY AUTOINCREMENT,
                  note_id INTEGER,
                  title TEXT NOT NULL,
                  content TEXT NOT NULL,
                  version_timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  FOREIGN KEY(note_id) REFERENCES notes(id))''')
    
    c.execute('''CREATE TABLE IF NOT EXISTS links
                 (id INTEGER PRIMARY KEY AUTOINCREMENT,
                  source_id INTEGER NOT NULL,
                  target_id INTEGER NOT NULL,
                  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  FOREIGN KEY(source_id) REFERENCES notes(id) ON DELETE CASCADE,
                  FOREIGN KEY(target_id) REFERENCES notes(id) ON DELETE CASCADE,
                  UNIQUE(source_id, target_id))''')
    
    c.execute('''CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5
                 (title, content)''')
    
    conn.commit()
    conn.close()

def get_db_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def parse_wikilinks(content):
    pattern = r'\[\[([^\]]+)\]\]'
    return re.findall(pattern, content)

def update_note_links(c, note_id, content):
    c.execute('DELETE FROM links WHERE source_id = ?', (note_id,))
    
    wikilinks = parse_wikilinks(content)
    for link_title in wikilinks:
        c.execute('SELECT id FROM notes WHERE title = ?', (link_title,))
        target_row = c.fetchone()
        if target_row:
            target_id = target_row['id']
            c.execute('INSERT OR IGNORE INTO links (source_id, target_id) VALUES (?, ?)',
                     (note_id, target_id))

def extract_snippet(text, query, window=50):
    query_lower = query.lower()
    text_lower = text.lower()
    pos = text_lower.find(query_lower)
    if pos == -1:
        return text[:100] + '...' if len(text) > 100 else text
    
    start = max(0, pos - window)
    end = min(len(text), pos + len(query) + window)
    
    snippet = text[start:end]
    if start > 0:
        snippet = '...' + snippet
    if end < len(text):
        snippet = snippet + '...'
    
    return snippet

def highlight_query(snippet, query):
    pattern = re.compile(re.escape(query), re.IGNORECASE)
    return pattern.sub(lambda m: f'<em>{m.group()}</em>', snippet)

class KnowledgeBaseHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        parsed_path = urllib.parse.urlparse(self.path)
        path = parsed_path.path
        
        if path == '/':
            self.send_response(200)
            self.send_header('Content-type', 'text/html; charset=utf-8')
            self.end_headers()
            with open('index.html', 'rb') as f:
                self.wfile.write(f.read())
            return
        
        if path == '/api/notes':
            conn = get_db_connection()
            c = conn.cursor()
            c.execute('''SELECT n.*, GROUP_CONCAT(t.name) as tags 
                         FROM notes n
                         LEFT JOIN note_tags nt ON n.id = nt.note_id
                         LEFT JOIN tags t ON nt.tag_id = t.id
                         GROUP BY n.id
                         ORDER BY n.updated_at DESC''')
            notes = []
            for row in c.fetchall():
                note = dict(row)
                note['tags'] = note['tags'].split(',') if note['tags'] else []
                notes.append(note)
            conn.close()
            self.send_json(notes)
            return
        
        if path.startswith('/api/notes/'):
            note_id = path.split('/')[-1]
            conn = get_db_connection()
            c = conn.cursor()
            c.execute('''SELECT n.*, GROUP_CONCAT(t.name) as tags 
                         FROM notes n
                         LEFT JOIN note_tags nt ON n.id = nt.note_id
                         LEFT JOIN tags t ON nt.tag_id = t.id
                         WHERE n.id = ?
                         GROUP BY n.id''', (note_id,))
            row = c.fetchone()
            if row:
                note = dict(row)
                note['tags'] = note['tags'].split(',') if note['tags'] else []
                
                c.execute('''SELECT n.id, n.title FROM notes n
                             JOIN links l ON n.id = l.target_id
                             WHERE l.source_id = ?''', (note_id,))
                outgoing = [dict(r) for r in c.fetchall()]
                
                c.execute('''SELECT n.id, n.title FROM notes n
                             JOIN links l ON n.id = l.source_id
                             WHERE l.target_id = ?''', (note_id,))
                incoming = [dict(r) for r in c.fetchall()]
                
                note['outgoing_links'] = outgoing
                note['incoming_links'] = incoming
                
                self.send_json(note)
            else:
                self.send_error(404, 'Note not found')
            conn.close()
            return
        
        if path.startswith('/api/notes/') and '/versions' in path:
            note_id = path.split('/')[-2]
            conn = get_db_connection()
            c = conn.cursor()
            c.execute('''SELECT id, title, version_timestamp 
                         FROM note_versions 
                         WHERE note_id = ? 
                         ORDER BY version_timestamp DESC''', (note_id,))
            versions = [dict(r) for r in c.fetchall()]
            conn.close()
            self.send_json(versions)
            return
        
        if path.startswith('/api/versions/'):
            version_id = path.split('/')[-1]
            conn = get_db_connection()
            c = conn.cursor()
            c.execute('SELECT * FROM note_versions WHERE id = ?', (version_id,))
            row = c.fetchone()
            if row:
                self.send_json(dict(row))
            else:
                self.send_error(404, 'Version not found')
            conn.close()
            return
        
        if path == '/api/search':
            query = urllib.parse.parse_qs(parsed_path.query).get('q', [''])[0]
            if not query:
                self.send_json([])
                return
            
            conn = get_db_connection()
            c = conn.cursor()
            c.execute('''SELECT rowid, title, 
                         snippet(notes_fts, 0, '<em>', '</em>', '...', 16) as title_snippet,
                         snippet(notes_fts, 1, '<em>', '</em>', '...', 16) as content_snippet
                         FROM notes_fts 
                         WHERE notes_fts MATCH ?
                         ORDER BY rank''', (query,))
            
            results = []
            for row in c.fetchall():
                snippet = row['content_snippet']
                if not snippet or snippet == '':
                    snippet = row['title_snippet']
                results.append({
                    'id': row['rowid'],
                    'title': row['title'],
                    'snippet': snippet
                })
            conn.close()
            self.send_json(results)
            return
        
        if path == '/api/tags':
            conn = get_db_connection()
            c = conn.cursor()
            c.execute('''SELECT t.name, COUNT(nt.note_id) as count
                         FROM tags t
                         JOIN note_tags nt ON t.id = nt.tag_id
                         GROUP BY t.id
                         ORDER BY count DESC''')
            tags = [dict(r) for r in c.fetchall()]
            conn.close()
            self.send_json(tags)
            return
        
        if path == '/api/graph':
            conn = get_db_connection()
            c = conn.cursor()
            c.execute('SELECT id, title FROM notes')
            nodes = [dict(r) for r in c.fetchall()]
            
            c.execute('SELECT source_id as source, target_id as target FROM links')
            edges = [dict(r) for r in c.fetchall()]
            
            conn.close()
            self.send_json({'nodes': nodes, 'edges': edges})
            return
        
        super().do_GET()
    
    def do_POST(self):
        if self.path == '/api/notes':
            content_length = int(self.headers['Content-Length'])
            post_data = json.loads(self.rfile.read(content_length))
            
            conn = get_db_connection()
            c = conn.cursor()
            try:
                c.execute('INSERT INTO notes (title, content) VALUES (?, ?)',
                         (post_data['title'], post_data['content']))
                note_id = c.lastrowid
                
                for tag_name in post_data.get('tags', []):
                    c.execute('INSERT OR IGNORE INTO tags (name) VALUES (?)', (tag_name,))
                    c.execute('SELECT id FROM tags WHERE name = ?', (tag_name,))
                    tag_id = c.fetchone()['id']
                    c.execute('INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?)',
                             (note_id, tag_id))
                
                update_note_links(c, note_id, post_data['content'])
                
                c.execute('INSERT INTO note_versions (note_id, title, content) VALUES (?, ?, ?)',
                         (note_id, post_data['title'], post_data['content']))
                
                c.execute('INSERT INTO notes_fts (rowid, title, content) VALUES (?, ?, ?)',
                         (note_id, post_data['title'], post_data['content']))
                
                conn.commit()
                self.send_json({'id': note_id, 'success': True})
            except sqlite3.IntegrityError:
                self.send_json({'success': False, 'error': 'Title already exists'}, 400)
            finally:
                conn.close()
            return
    
    def do_PUT(self):
        if self.path.startswith('/api/notes/'):
            note_id = self.path.split('/')[-1]
            content_length = int(self.headers['Content-Length'])
            put_data = json.loads(self.rfile.read(content_length))
            
            conn = get_db_connection()
            c = conn.cursor()
            try:
                c.execute('SELECT title FROM notes WHERE id = ?', (note_id,))
                old_note = c.fetchone()
                if not old_note:
                    self.send_error(404, 'Note not found')
                    return
                
                c.execute('UPDATE notes SET title = ?, content = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
                         (put_data['title'], put_data['content'], note_id))
                
                c.execute('DELETE FROM note_tags WHERE note_id = ?', (note_id,))
                for tag_name in put_data.get('tags', []):
                    c.execute('INSERT OR IGNORE INTO tags (name) VALUES (?)', (tag_name,))
                    c.execute('SELECT id FROM tags WHERE name = ?', (tag_name,))
                    tag_id = c.fetchone()['id']
                    c.execute('INSERT INTO note_tags (note_id, tag_id) VALUES (?, ?)',
                             (note_id, tag_id))
                
                update_note_links(c, note_id, put_data['content'])
                
                c.execute('INSERT INTO note_versions (note_id, title, content) VALUES (?, ?, ?)',
                         (note_id, put_data['title'], put_data['content']))
                
                c.execute('UPDATE notes_fts SET title = ?, content = ? WHERE rowid = ?',
                         (put_data['title'], put_data['content'], note_id))
                
                conn.commit()
                self.send_json({'success': True})
            except sqlite3.IntegrityError:
                self.send_json({'success': False, 'error': 'Title already exists'}, 400)
            finally:
                conn.close()
            return
    
    def do_DELETE(self):
        if self.path.startswith('/api/notes/'):
            note_id = self.path.split('/')[-1]
            
            conn = get_db_connection()
            c = conn.cursor()
            
            c.execute('DELETE FROM note_tags WHERE note_id = ?', (note_id,))
            c.execute('DELETE FROM note_versions WHERE note_id = ?', (note_id,))
            c.execute('DELETE FROM links WHERE source_id = ? OR target_id = ?', (note_id, note_id))
            c.execute('DELETE FROM notes_fts WHERE rowid = ?', (note_id,))
            c.execute('DELETE FROM notes WHERE id = ?', (note_id,))
            
            conn.commit()
            conn.close()
            self.send_json({'success': True})
            return
    
    def send_json(self, data, status=200):
        self.send_response(status)
        self.send_header('Content-type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))
    
    def log_message(self, format, *args):
        pass

if __name__ == '__main__':
    init_db()
    import socket
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(("127.0.0.1", PORT), KnowledgeBaseHandler) as httpd:
        print(f"Server running at http://localhost:{PORT}")
        httpd.serve_forever()
