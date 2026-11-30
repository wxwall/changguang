# 微信小程序工作区规范

## 代码修改后自动手机预览
- 每次修改 `miniprogram/` 目录下的小程序代码并完成测试验证后（且非纯排查/纯提问场景），自动调用微信开发者工具 CLI 触发真机手机预览（使用 `auto-preview`，不要只生成二维码 `preview`）：
  ```powershell
  & "D:\soft\miniprogram\微信web开发者工具\cli.bat" auto-preview --project "D:\github\changguang\miniprogram"
  ```
- 若改动涉及云函数（`miniprogram/cloudfunctions/`），在汇报中提醒用户右键对应云函数执行「上传并部署：云端安装依赖」。
