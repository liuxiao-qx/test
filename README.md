# 叠岸版画社

静态中文首页入口为 `index.html`。在仓库根目录运行 `python3 -m http.server 8000` 后访问 http://localhost:8000/ 。

品牌、商品与价格在 `index.html`，四幅示例版画在 `assets/images/`，响应式布局在 `assets/styles.css`。
回归测试命令为 `python3 -B -m unittest discover -v`。

代码发布与云部署状态可在需求结果中分别查看。
云部署未执行时，需求结果会说明缺少的配置。
未核验的部署条件会单独列出。
云部署使用部署节点绑定的 Codex 对话。

## 交付验证

商品报价以首页商品卡为准。
更新后请刷新页面查看最新报价。
如需查看交付进度，可按项目查询。
QUEUE-DEPENDENCY-CHECK-17
