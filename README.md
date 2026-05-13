# 个人知识库管理系统

一个纯原生技术栈构建的个人知识管理工具，支持笔记管理、双向链接、知识图谱、全文搜索等功能。

## 技术栈

- **前端**: 原生 HTML + CSS + JavaScript
- **后端**: Python 标准库 (http.server + sqlite3)
- **数据库**: SQLite + FTS5 全文搜索

## 功能特性

### 1. 笔记管理
- 创建、编辑、删除笔记
- 实时 Markdown 预览（支持标题、粗斜体、代码块、列表、链接）
- 标签系统

### 2. 双向链接
- 使用 `[[笔记标题]]` 语法创建链接
- 自动检测出站链接和入站链接
- 点击预览中的链接可直接跳转

### 3. 知识图谱
- Canvas 绘制笔记间的引用关系
- 节点支持拖拽
- 点击节点打开对应笔记

### 4. 全文搜索
- SQLite FTS5 全文索引
- 搜索结果高亮显示
- 实时搜索建议

### 5. 版本历史
- 每次保存自动生成版本快照
- 可查看历史版本内容
- 版本列表按时间排序

### 6. 标签云
- 统计标签使用频率
- 字体大小按频率动态变化

## 使用方法

1. 启动服务器：
   ```bash
   python3 server.py
   ```

2. 在浏览器中访问：
   ```
   http://localhost:8888
   ```

## 文件结构

```
.
├── server.py      # 后端服务器
├── index.html     # 前端页面
├── style.css      # 样式文件
├── app.js         # 前端逻辑
├── knowledge_base.db  # SQLite数据库（自动创建）
└── README.md      # 说明文档
```

## API 接口

- `GET /api/notes` - 获取所有笔记
- `GET /api/notes/:id` - 获取单篇笔记详情
- `POST /api/notes` - 创建新笔记
- `PUT /api/notes/:id` - 更新笔记
- `DELETE /api/notes/:id` - 删除笔记
- `GET /api/notes/:id/versions` - 获取笔记版本历史
- `GET /api/versions/:id` - 获取特定版本内容
- `GET /api/search?q=:query` - 全文搜索
- `GET /api/tags` - 获取标签统计
- `GET /api/graph` - 获取知识图谱数据

## 注意事项

- 无需安装任何第三方依赖包
- 数据库文件会在首次运行时自动创建
- 支持 Python 3.7+
