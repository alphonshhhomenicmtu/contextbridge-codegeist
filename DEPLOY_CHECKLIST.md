# ContextBridge — 3-Minute Forge Deployment Checklist

Follow these steps to register, deploy, and generate the public Atlassian installation link required for Devpost Codegeist 2026 judging.

## 1. Install & Authenticate Forge CLI

```bash
npm install -g @forge/cli
forge login
```

## 2. Build the Custom UI & Register the App

```bash
cd contextbridge-codegeist
npm install
npm test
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
