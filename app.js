class KnowledgeBase {
    constructor() {
        this.currentNoteId = null;
        this.notes = [];
        this.tags = [];
        this.graphData = { nodes: [], edges: [] };
        this.nodePositions = {};
        this.draggingNode = null;
        this.init();
    }

    init() {
        this.bindEvents();
        this.loadNotes();
        this.loadTags();
        this.setupMarkdownPreview();
        this.setupGraph();
    }

    bindEvents() {
        document.getElementById('newNoteBtn').addEventListener('click', () => this.newNote());
        document.getElementById('saveNoteBtn').addEventListener('click', () => this.saveNote());
        document.getElementById('deleteNoteBtn').addEventListener('click', () => this.deleteNote());
        document.getElementById('showVersionsBtn').addEventListener('click', () => this.showVersions());
        document.getElementById('closeVersionsBtn').addEventListener('click', () => this.hideVersions());
        document.getElementById('showEditorBtn').addEventListener('click', () => this.showView('editor'));
        document.getElementById('showGraphBtn').addEventListener('click', () => this.showView('graph'));
        document.getElementById('refreshGraphBtn').addEventListener('click', () => this.loadGraph());
        document.getElementById('searchInput').addEventListener('input', (e) => this.search(e.target.value));
        document.getElementById('searchInput').addEventListener('focus', (e) => {
            if (e.target.value) this.search(e.target.value);
        });
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.search-box')) {
                document.getElementById('searchResults').classList.remove('active');
            }
        });
        document.getElementById('tagsInput').addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                this.addTagFromInput();
            }
        });
    }

    renderMarkdown(text) {
        if (!text) return '';
        let html = text;
        
        html = html.replace(/```([\s\S]*?)```/g, (match, code) => {
            return `<pre><code>${this.escapeHtml(code.trim())}</code></pre>`;
        });
        
        html = html.replace(/^# (.*?)$/gm, '<h1>$1</h1>');
        html = html.replace(/^## (.*?)$/gm, '<h2>$1</h2>');
        html = html.replace(/^### (.*?)$/gm, '<h3>$1</h3>');
        
        html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');
        
        html = html.replace(/`(.*?)`/g, '<code>$1</code>');
        
        html = html.replace(/^- (.*?)$/gm, '<li>$1</li>');
        html = html.replace(/^(\d+)\. (.*?)$/gm, '<li>$2</li>');
        
        const listRegex = /(<li>.*<\/li>\n?)+/g;
        html = html.replace(listRegex, (match) => {
            return `<ul>${match}</ul>`;
        });
        
        html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>');
        
        html = html.replace(/\[\[([^\]]+)\]\]/g, (match, title) => {
            return `<a class="wikilink" data-title="${this.escapeHtml(title)}" href="#">${this.escapeHtml(title)}</a>`;
        });
        
        html = html.replace(/^(?!<[hlu]|<pre|<p)(.*?)$/gm, (match, content) => {
            if (content.trim()) return `<p>${content}</p>`;
            return match;
        });
        
        return html;
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    setupMarkdownPreview() {
        const contentTextarea = document.getElementById('noteContent');
        contentTextarea.addEventListener('input', () => {
            this.updatePreview();
        });
    }

    updatePreview() {
        const content = document.getElementById('noteContent').value;
        const preview = document.getElementById('markdownPreview');
        preview.innerHTML = this.renderMarkdown(content);
        
        preview.querySelectorAll('.wikilink').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                const title = link.dataset.title;
                this.openNoteByTitle(title);
            });
        });
    }

    openNoteByTitle(title) {
        const note = this.notes.find(n => n.title === title);
        if (note) {
            this.loadNote(note.id);
        } else {
            document.getElementById('noteTitle').value = title;
            document.getElementById('noteContent').value += `\n\n[[${title}]]`;
            this.updatePreview();
        }
    }

    async loadNotes() {
        try {
            const response = await fetch('/api/notes');
            this.notes = await response.json();
            this.renderNoteList();
        } catch (error) {
            console.error('Error loading notes:', error);
        }
    }

    renderNoteList() {
        const noteList = document.getElementById('noteList');
        noteList.innerHTML = '';
        
        this.notes.forEach(note => {
            const item = document.createElement('div');
            item.className = `note-item ${note.id === this.currentNoteId ? 'active' : ''}`;
            item.innerHTML = `
                <div class="note-item-title">${this.escapeHtml(note.title)}</div>
                <div class="note-item-date">${new Date(note.updated_at).toLocaleDateString()}</div>
            `;
            item.addEventListener('click', () => this.loadNote(note.id));
            noteList.appendChild(item);
        });
    }

    async loadNote(noteId) {
        try {
            const response = await fetch(`/api/notes/${noteId}`);
            const note = await response.json();
            
            this.currentNoteId = noteId;
            document.getElementById('noteTitle').value = note.title;
            document.getElementById('noteContent').value = note.content;
            
            this.renderTags(note.tags || []);
            this.updatePreview();
            this.renderNoteList();
            this.renderLinks(note.outgoing_links || [], note.incoming_links || []);
        } catch (error) {
            console.error('Error loading note:', error);
        }
    }

    renderTags(tags) {
        const tagsDisplay = document.getElementById('tagsDisplay');
        tagsDisplay.innerHTML = '';
        
        tags.forEach(tag => {
            const tagItem = document.createElement('span');
            tagItem.className = 'tag-item';
            tagItem.innerHTML = `
                ${this.escapeHtml(tag)}
                <span class="tag-remove" data-tag="${this.escapeHtml(tag)}">&times;</span>
            `;
            tagItem.querySelector('.tag-remove').addEventListener('click', (e) => {
                this.removeTag(e.target.dataset.tag);
            });
            tagsDisplay.appendChild(tagItem);
        });
    }

    getCurrentTags() {
        const tags = [];
        document.querySelectorAll('.tag-item').forEach(item => {
            tags.push(item.querySelector('.tag-remove').dataset.tag);
        });
        return tags;
    }

    addTagFromInput() {
        const input = document.getElementById('tagsInput');
        const newTag = input.value.trim().replace(',', '');
        
        if (newTag && !this.getCurrentTags().includes(newTag)) {
            const tags = [...this.getCurrentTags(), newTag];
            this.renderTags(tags);
        }
        
        input.value = '';
    }

    removeTag(tag) {
        const tags = this.getCurrentTags().filter(t => t !== tag);
        this.renderTags(tags);
    }

    renderLinks(outgoing, incoming) {
        const outgoingList = document.getElementById('outgoingLinks');
        const incomingList = document.getElementById('incomingLinks');
        
        outgoingList.innerHTML = '';
        incomingList.innerHTML = '';
        
        outgoing.forEach(link => {
            const item = document.createElement('div');
            item.className = 'link-item';
            item.textContent = link.title;
            item.addEventListener('click', () => this.loadNote(link.id));
            outgoingList.appendChild(item);
        });
        
        incoming.forEach(link => {
            const item = document.createElement('div');
            item.className = 'link-item';
            item.textContent = link.title;
            item.addEventListener('click', () => this.loadNote(link.id));
            incomingList.appendChild(item);
        });
    }

    newNote() {
        this.currentNoteId = null;
        document.getElementById('noteTitle').value = '';
        document.getElementById('noteContent').value = '';
        document.getElementById('tagsInput').value = '';
        this.renderTags([]);
        this.updatePreview();
        this.renderLinks([], []);
        this.renderNoteList();
        this.showView('editor');
    }

    async saveNote() {
        const title = document.getElementById('noteTitle').value.trim();
        const content = document.getElementById('noteContent').value;
        const tags = this.getCurrentTags();
        
        if (!title) {
            alert('请输入笔记标题');
            return;
        }
        
        try {
            const url = this.currentNoteId ? `/api/notes/${this.currentNoteId}` : '/api/notes';
            const method = this.currentNoteId ? 'PUT' : 'POST';
            
            const response = await fetch(url, {
                method: method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title, content, tags })
            });
            
            const result = await response.json();
            
            if (result.success || result.id) {
                if (result.id) {
                    this.currentNoteId = result.id;
                }
                await this.loadNotes();
                await this.loadTags();
                await this.loadGraph();
            } else {
                alert(result.error || '保存失败');
            }
        } catch (error) {
            console.error('Error saving note:', error);
        }
    }

    async deleteNote() {
        if (!this.currentNoteId) {
            alert('请先选择要删除的笔记');
            return;
        }
        
        if (!confirm('确定要删除这篇笔记吗？')) {
            return;
        }
        
        try {
            await fetch(`/api/notes/${this.currentNoteId}`, { method: 'DELETE' });
            this.newNote();
            await this.loadTags();
            await this.loadGraph();
        } catch (error) {
            console.error('Error deleting note:', error);
        }
    }

    async showVersions() {
        if (!this.currentNoteId) {
            alert('请先选择笔记');
            return;
        }
        
        try {
            const response = await fetch(`/api/notes/${this.currentNoteId}/versions`);
            const versions = await response.json();
            
            const versionsList = document.getElementById('versionsList');
            versionsList.innerHTML = '';
            
            versions.forEach(version => {
                const item = document.createElement('div');
                item.className = 'version-item';
                item.innerHTML = `
                    <div class="version-item-title">${this.escapeHtml(version.title)}</div>
                    <div class="version-item-date">${new Date(version.version_timestamp).toLocaleString()}</div>
                `;
                item.addEventListener('click', () => this.loadVersion(version.id));
                versionsList.appendChild(item);
            });
            
            document.getElementById('versionsModal').classList.add('active');
        } catch (error) {
            console.error('Error loading versions:', error);
        }
    }

    hideVersions() {
        document.getElementById('versionsModal').classList.remove('active');
    }

    async loadVersion(versionId) {
        try {
            const response = await fetch(`/api/versions/${versionId}`);
            const version = await response.json();
            
            const preview = document.getElementById('versionPreview');
            preview.innerHTML = this.renderMarkdown(version.content);
            
            document.querySelectorAll('.version-item').forEach(item => {
                item.classList.remove('active');
            });
            event.target.closest('.version-item').classList.add('active');
        } catch (error) {
            console.error('Error loading version:', error);
        }
    }

    showView(viewName) {
        document.querySelectorAll('.view').forEach(view => view.classList.remove('active'));
        document.getElementById(`${viewName}View`).classList.add('active');
        
        document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
        document.getElementById(`show${viewName.charAt(0).toUpperCase() + viewName.slice(1)}Btn`).classList.add('active');
        
        if (viewName === 'graph') {
            this.resizeGraph();
            this.drawGraph();
        }
    }

    async loadTags() {
        try {
            const response = await fetch('/api/tags');
            this.tags = await response.json();
            this.renderTagCloud();
        } catch (error) {
            console.error('Error loading tags:', error);
        }
    }

    renderTagCloud() {
        const tagCloud = document.getElementById('tagCloud');
        tagCloud.innerHTML = '';
        
        if (this.tags.length === 0) {
            tagCloud.innerHTML = '<p style="color: #999; font-size: 0.9rem;">暂无标签</p>';
            return;
        }
        
        const maxCount = Math.max(...this.tags.map(t => t.count));
        const minCount = Math.min(...this.tags.map(t => t.count));
        
        this.tags.forEach(tag => {
            const size = this.calculateTagSize(tag.count, minCount, maxCount);
            const item = document.createElement('span');
            item.className = 'tag-cloud-item';
            item.textContent = tag.name;
            item.style.fontSize = `${size}rem`;
            tagCloud.appendChild(item);
        });
    }

    calculateTagSize(count, minCount, maxCount) {
        if (maxCount === minCount) return 0.9;
        const ratio = (count - minCount) / (maxCount - minCount);
        return 0.75 + ratio * 0.5;
    }

    async search(query) {
        const searchResults = document.getElementById('searchResults');
        
        if (!query.trim()) {
            searchResults.classList.remove('active');
            return;
        }
        
        try {
            const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
            const results = await response.json();
            
            searchResults.innerHTML = '';
            
            if (results.length === 0) {
                searchResults.innerHTML = '<div style="padding: 1rem; color: #999;">无搜索结果</div>';
            } else {
                results.forEach(result => {
                    const item = document.createElement('div');
                    item.className = 'search-result-item';
                    item.innerHTML = `
                        <h4>${this.escapeHtml(result.title)}</h4>
                        <p>${result.snippet}</p>
                    `;
                    item.addEventListener('click', () => {
                        this.loadNote(result.id);
                        searchResults.classList.remove('active');
                        document.getElementById('searchInput').value = '';
                    });
                    searchResults.appendChild(item);
                });
            }
            
            searchResults.classList.add('active');
        } catch (error) {
            console.error('Error searching:', error);
        }
    }

    setupGraph() {
        const canvas = document.getElementById('graphCanvas');
        const ctx = canvas.getContext('2d');
        
        window.addEventListener('resize', () => {
            this.resizeGraph();
            this.drawGraph();
        });
        
        canvas.addEventListener('mousedown', (e) => this.handleGraphMouseDown(e));
        canvas.addEventListener('mousemove', (e) => this.handleGraphMouseMove(e));
        canvas.addEventListener('mouseup', () => this.handleGraphMouseUp());
        canvas.addEventListener('mouseleave', () => this.handleGraphMouseUp());
        canvas.addEventListener('click', (e) => this.handleGraphClick(e));
        
        this.loadGraph();
    }

    resizeGraph() {
        const canvas = document.getElementById('graphCanvas');
        const container = canvas.parentElement;
        canvas.width = container.clientWidth;
        canvas.height = container.clientHeight;
    }

    async loadGraph() {
        try {
            const response = await fetch('/api/graph');
            this.graphData = await response.json();
            this.initializeNodePositions();
            this.drawGraph();
        } catch (error) {
            console.error('Error loading graph:', error);
        }
    }

    initializeNodePositions() {
        const canvas = document.getElementById('graphCanvas');
        const centerX = canvas.width / 2;
        const centerY = canvas.height / 2;
        const radius = Math.min(canvas.width, canvas.height) * 0.35;
        
        this.graphData.nodes.forEach((node, index) => {
            if (!this.nodePositions[node.id]) {
                const angle = (index / this.graphData.nodes.length) * 2 * Math.PI;
                this.nodePositions[node.id] = {
                    x: centerX + radius * Math.cos(angle),
                    y: centerY + radius * Math.sin(angle)
                };
            }
        });
    }

    drawGraph() {
        const canvas = document.getElementById('graphCanvas');
        const ctx = canvas.getContext('2d');
        
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        
        this.graphData.edges.forEach(edge => {
            const sourcePos = this.nodePositions[edge.source];
            const targetPos = this.nodePositions[edge.target];
            
            if (sourcePos && targetPos) {
                ctx.beginPath();
                ctx.moveTo(sourcePos.x, sourcePos.y);
                ctx.lineTo(targetPos.x, targetPos.y);
                ctx.strokeStyle = '#cbd5e0';
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }
        });
        
        this.graphData.nodes.forEach(node => {
            const pos = this.nodePositions[node.id];
            if (!pos) return;
            
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, 25, 0, 2 * Math.PI);
            ctx.fillStyle = node.id === this.currentNoteId ? '#667eea' : '#764ba2';
            ctx.fill();
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 3;
            ctx.stroke();
            
            ctx.fillStyle = '#fff';
            ctx.font = '12px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            
            const displayTitle = node.title.length > 8 ? node.title.substring(0, 8) + '...' : node.title;
            ctx.fillText(displayTitle, pos.x, pos.y);
        });
    }

    handleGraphMouseDown(e) {
        const canvas = document.getElementById('graphCanvas');
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        for (const node of this.graphData.nodes) {
            const pos = this.nodePositions[node.id];
            if (!pos) continue;
            
            const distance = Math.sqrt((x - pos.x) ** 2 + (y - pos.y) ** 2);
            if (distance <= 25) {
                this.draggingNode = node.id;
                break;
            }
        }
    }

    handleGraphMouseMove(e) {
        if (!this.draggingNode) return;
        
        const canvas = document.getElementById('graphCanvas');
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        this.nodePositions[this.draggingNode] = { x, y };
        this.drawGraph();
    }

    handleGraphMouseUp() {
        this.draggingNode = null;
    }

    handleGraphClick(e) {
        if (this.draggingNode) return;
        
        const canvas = document.getElementById('graphCanvas');
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        for (const node of this.graphData.nodes) {
            const pos = this.nodePositions[node.id];
            if (!pos) continue;
            
            const distance = Math.sqrt((x - pos.x) ** 2 + (y - pos.y) ** 2);
            if (distance <= 25) {
                this.loadNote(node.id);
                this.drawGraph();
                break;
            }
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new KnowledgeBase();
});
