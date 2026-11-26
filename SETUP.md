# 联网版部署步骤（Supabase + GitHub Pages）

只需要做一次。前端配置（`config.js`）已经填好了你的 Project URL 和 publishable key。

## 1. 建数据库表（SQL Editor）

1. 打开 Supabase 控制台 → 你的项目 → 左侧 **SQL Editor** → **New query**。
2. 打开仓库里的 `supabase/migrations/20261126000000_werewolf_online.sql`，全选复制，粘贴进去。
3. 点右下角 **Run**。看到 `Success. No rows returned` 就对了。
   - 这个文件可以重复运行，不会出错。
   - 如果弹出“这段 SQL 有破坏性操作（drop policy）”的确认框，点确认即可（它只是先删掉同名旧规则再重建）。

## 2. 确认匿名登录已打开

控制台 → **Authentication** → **Sign In / Providers**（或 Providers）→ **Anonymous Sign-Ins** 打开 → Save。
（已检查过：目前是开着的。）

## 3. 部署服务器函数 `game`

推荐用命令行，以后改规则时我可以直接帮你重新部署。

1. 在 PowerShell 里运行下面这行，会打开浏览器让你登录 Supabase，点同意：

   ```powershell
   npx supabase login
   ```

2. 登录完告诉 Claude，Claude 会运行：

   ```powershell
   npx supabase functions deploy game --project-ref bmptjvdelnlennhkopyc --no-verify-jwt --use-api
   ```

   `--no-verify-jwt` 是必须的：函数自己会检查每个请求是谁发的。

**不想装命令行的备选办法（控制台网页）：**
控制台 → **Edge Functions** → **Deploy a new function** → **Via Editor** → 函数名填 `game` → 把 `supabase/functions/game/index.ts` 的全部内容粘贴进去替换默认代码 → **Deploy**。
部署完进入这个函数的 **Settings / Details**，把 **Verify JWT（Enforce JWT verification）关掉** → Save。

## 4. 发布网页（GitHub Pages）

GitHub 仓库 → **Settings** → **Pages** → Source 选 **Deploy from a branch** → Branch 选 `main`、文件夹 `/ (root)` → Save。
一两分钟后网址是 `https://fumumumuvivian.github.io/WereWolf/`。

## 安全说明

- `config.js` 里的 publishable / anon key 本来就是公开的，放在网页里没关系。
- **永远不要**把 `service_role` / `secret` key 发给任何人或写进文件。服务器函数会自动拿到它，你不需要手动填。
- 每个人的身份只存在 `room_secrets` 表（手机完全读不到）和本人的 `player_views` 行（只有本人能读）。
