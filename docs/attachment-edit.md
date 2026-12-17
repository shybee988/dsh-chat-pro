# 已发送消息的附件编辑

官方编辑框只能改文字。这里在原铅笔入口上加一条小接缝，让已发送消息也能移除、替换或追加附件；仍使用原来的编辑框、发送/取消按钮与分支版本切换。

## 边界

- **只有 DeepSeek 网页版路径支持**。提交时由宿主判断当前模型路径：默认网页版（没有 `dsh` 路由）或显式选回 DeepSeek 网页版时应用；第三方模型不应用附件修改、不上传，也不写附件事务，仍走官方文字编辑并得到原本的「当前模型不支持图片或文件附件」报错。
- 规则由宿主决定，IndexedDB 写入只由页面执行。宿主没有 IndexedDB 接口，也不保存或读取面板数据。
- 编辑成功会新建提问/回答版本并切换过去，旧版本保持原样。保留的附件继续引用原记录；替换或追加的文件先走官方上传取得新附件记录和 `serverId`；被移除的旧记录不删除。
- 取消或任何一步失败都不会新增消息版本。旧记录只在没有会话摘要引用时由删除会话的既有清理流程处理。

## 提交流程

1. 点铅笔时，页面记下原消息附件的快照。编辑框里可以移除旧附件、选新文件替换它，或继续添加文件；新文件各有一个稳定的临时 ID。
2. 点「发送」：
   - 只改文字、没有附件变化：直接走官方 `editMessage`。
   - 改了附件：向 `POST /webchat/api/edit/plan` 提交会话/消息标识、开始编辑时的旧附件 ID、要保留的旧 ID、新增附件 ID 和当前模型路由。
3. 宿主返回 `apply:false`：页面回到官方文字编辑，不写附件事务。
4. 宿主返回写回方案：页面先核对方案与当前快照一致，再依次用官方上传取得每个新附件的 `serverId`，最后调用单事务写入代理。宿主方案包含新提问/回答 ID、最终 `fileIds`（保留的旧附件按原顺序，新附件排在后面）。
5. `commitAttachmentEdit` 在一个覆盖 `files`、`sessions`、`sessionSummaries` 的读写事务里，先核对原消息附件是否仍等于开始编辑时的快照，再写新文件记录、新消息版本/回答和摘要。附件快照、方案或标识任何一项对不上都会中止事务；页面提示冲突，不覆盖新变化。
6. 事务成功后页面更新内存中的会话，并沿用官方 `streamReply` 重新生成；模型请求里的提问只包含新版本的 `files`。

## 失败与并发

- 宿主的 `/webchat/api/edit/plan` 与其他 `/webchat` 接口走同一套 Host/Origin 与会话凭据检查。
- 等待方案或上传期间，如果消息附件、当前分支、会话或模型已发生变化，页面会放弃提交；已上传的远端文件可能成为未被引用的文件，但不会覆盖旧附件。
- 单事务失败会回滚，不会只写一半文件或只追加消息版本。
- 这次编辑专用的上传任务在提交尝试结束后从内存任务表释放，不进入输入框草稿。

## 改动位置

- 宿主规则：`src/edit-plan.js`、`src/webview.js` 的 `POST /webchat/api/edit/plan`。
- 前端接缝：`webview/patches/0001-dsh-integration.patch` 中的 `attachment-edit.ts`、`db.ts` 的 `commitAttachmentEdit`、`store.ts` 的 `editMessageWithAttachments` 和 `UserMessage.tsx` 的附件操作区。补丁由 `scripts/build-webview.ps1` 应用到上游源码并构建进 `webview/dist`。
- 单元测试：`test/edit-plan.test.js`。

## 上游同步（维护重点）

前端接缝全部落在累积补丁 `webview/patches/0001-dsh-integration.patch` 里，其中附件编辑直接依赖上游 `chat-demo` 的四处：

- `src/services/chat/attachment-edit.ts`：新增的附件编辑规则与类型；
- `src/services/chat/db.ts`：`commitAttachmentEdit`，校验原附件快照后，在一个 IndexedDB 事务里写回新文件记录、消息版本和摘要；
- `src/services/chat/store.ts`：`editMessageWithAttachments`，驱动上传新附件、写回和重新生成；
- `src/components/messages/UserMessage.tsx`：编辑框里的附件移除/替换/追加操作区（配套样式在 `UserMessage.module.css`）。

上游 `chat-demo` 一旦改到编辑、附件上传或消息分支写入相关逻辑，这个补丁就可能需要重新对齐，这是后续维护最需要盯的地方。升级时把 `scripts/build-webview.ps1` 的 `$upstream` 换到新提交再构建；`git apply` 冲突或构建失败先检查上面四处，不要直接改 `webview/dist` 的压缩产物。对齐后按下方「已验证的页面路径」逐项复测，再提交重新生成的前端产物。

## 已验证的页面路径

以下通过真实 DSH 面板的页面脚本完成，不是只测纯函数：

1. 发送带 `keep.txt`、`remove.txt` 的消息 → 编辑移除 `remove.txt` → 重新发送：出现新版本，模型只看到 `keep.txt`；旧版本和旧文件记录仍在。
2. 在同条消息把附件替换为 `replacement.txt` → 重新发送：新版本只引用新附件及其 `serverId`，模型读到新文件内容；旧记录未被覆盖，摘要包含新旧文件 ID。
3. 移除到零附件后再发送：消息内容与文件均为空时按钮不可发送；有文字时可发送，模型收到无附件的提问。
4. 选第三方模型后在编辑框移除附件再发送：不写附件事务，仍产生官方的「当前模型不支持图片或文件附件」报错。
5. 打开编辑后先从另一个页面改掉原消息的附件，再发送：出现冲突提示，没有新增版本或文件。
6. 只改文字、不改附件：仍走官方编辑，附件 ID 与 `serverId` 不变。
