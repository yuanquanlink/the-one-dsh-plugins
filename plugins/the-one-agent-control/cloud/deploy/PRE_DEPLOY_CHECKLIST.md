# V1.5.2 Scoped Bridge + DSH Executor — 生产部署前清单

> 当前未部署、未重启生产、未启用真实 QQ、未调用真实 DSH 模型。

## 1. 代码与测试

- [ ] Scoped Bridge API 10/10、迁移 2/2、Worker 状态 2/2。
- [ ] Windows auth 11/11、Windows scoped 6/6、Adapter 20/20、主测试 51/51。
- [ ] DSH Executor 7/7、DSH Worker 1/1、QQ DSH 闭环 1/1。
- [ ] `git diff --check` 无输出。
- [ ] 没有真实 Token/密钥进入仓库、日志、聊天。

## 2. 认证边界

- [ ] Admin Token 与 Bridge Token 分离；Bridge 不带 Admin 权限。
- [ ] Bridge scope 固定 target Worker/project/taskType/agent/source。
- [ ] Bridge token 文件绝对路径、Git 仓库外、仅当前用户可读。
- [ ] 撤销/轮换后旧 token 立即失效。
- [ ] Bridge 不能访问 Admin/Worker API，只能操作自身任务。
- [ ] 普通 HTTP 只用于明确配置的 Tailscale/loopback origin；HTTPS 保持证书校验。

## 3. DSH Executor（默认关闭）

- [ ] Worker 仅在 `--dsh-executor --dsh-path` 时报告 dsh agent。
- [ ] `DSH_HOME` 指向真实 DSH 配置；headless patch 不含密钥。
- [ ] 任务固定 `--permission-mode read-only --approval-policy never`，检查 git status。
- [ ] 不通过 QQ 指定路径/模型/凭据。
- [ ] 先用真实 smoke-project 做一次人工批准只读任务。
- [ ] 真实 DSH 模型已完成一次 smoke-project 只读验收（见验收报告）；生产规模/质量/沙箱 ACL/取消/超时仍需人工验收。
- [ ] **阻塞项**：read-only 仅阻止写入，PowerShell 仍可读取项目外文件；未完成专用低权限账户/ACL 或路径白名单前，禁止启用真实 QQ。

## 4. 备份

```bash
sudo AC_DATA_DIR=/var/lib/the-one-agent-control \
     AC_BACKUP_DIR=/var/backups/the-one-agent-control \
     bash cloud/deploy/backup.sh
sqlite3 <backup>.sqlite "PRAGMA integrity_check;"
```

- 迁移前停止服务并备份 SQLite/WAL。
- 迁移失败拒绝启动；不得伪造健康状态，恢复备份。
- 不备份 Admin/Bridge Token 到不受控位置。

## 5. 部署

1. 停止服务。
2. 备份并验证。
3. 新 release 独立目录。
4. 替换 cloud service。
5. 启动，验证 `/health`、旧 Worker 心跳、Admin bridge-clients。
6. 创建/保存 scoped Bridge token 到 Windows 用户 profile。
7. 配置 `qqCloud.enabled=false`，本地测试。
8. 配置 DSH Executor（默认关闭），人工真实只读任务。
9. 用户明确批准后才启用真实 QQ。

## 6. 回滚

```bash
sudo systemctl stop agent-control-cloud.service
sudo bash cloud/deploy/rollback.sh /opt/the-one-agent-control-cloud-previous
```

- 保留数据库/任务历史。
- 撤销 Bridge Client；本地关闭 qqCloud；DSH 默认关闭。
- 不修改 Windows Worker/计划任务。

## 7. 未验证

- 真实腾讯云/Tailscale/TLS。
- 真实 DSH 模型/账号/沙箱/ACL。
- 真实 QQ/NapCat/OneBot。
- 真实 Worker/Codex/DSH 执行质量与配额。
- 生产备份恢复演练。
