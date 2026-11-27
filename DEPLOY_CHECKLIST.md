# ContextBridge: 3-minute Forge deployment checklist

Follow these steps from the repository root to register, deploy, and copy the public Atlassian installation link for Devpost Codegeist 2026. A GitHub clone of this app is named `contextbridge-codegeist`. Inside the agent-earn monorepo the folder is `devpost/codegeist-2026-contextbridge`. Run the commands in the folder you actually have open.

## 1. Install & Authenticate Forge CLI

```bash
npm install -g @forge/cli
forge login
```

## 2. Build the Custom UI & Register the App

```bash
npm install
npm test    # expect 32 passed, 32 total
npm run build
forge register
```

> `forge register` automatically updates `app.id` in `manifest.yml` with your Atlassian Developer app ARI.

## 3. Deploy & Install on Your Free Atlassian Cloud Developer Site

```bash
forge deploy
forge install
```

Select **Jira** (and optionally **Confluence**) and choose your free Atlassian Cloud Developer site.

## 4. Enable Distribution & MCP Exposure

1. Open [Atlassian Developer Console](https://developer.atlassian.com/console/myapps/) → **ContextBridge** → **Distribution** → toggle **Sharing** ON to copy your public installation link for Devpost.
2. In **Atlassian Administration** → **Apps** → **ContextBridge**, enable **Expose tools to MCP-compatible apps** to activate `https://mcp.atlassian.com/forge/<appId>`.
3. Open any Jira issue (e.g., `INC-402`) and click **ContextBridge Incident Graph** in the issue panel, or open **Rovo Chat** and select **ContextBridge Incident Copilot**.
