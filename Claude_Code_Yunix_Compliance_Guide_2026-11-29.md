# Claude Code + Yunix: Compliance and Safe-Development Guide

**Reviewed:** November 29, 2026  
**Purpose:** Help develop Yunix without accidentally violating Anthropic's terms or attempting to bypass Claude Code safeguards.  
**Status:** Practical compliance summary, not legal advice. Anthropic can change its terms and policies; check the linked official pages before relying on this guide.

---

## 1. The most important distinction

There are two different activities that should not be confused:

### A. Using Claude Code as a development tool

Examples:
- Writing and reviewing React, TypeScript, Rust, SQL, and CSS.
- Building Yunix's trading journal, dashboard, analytics, charts, import/export, and certificate features.
- Debugging storage, persistence, desktop packaging, and UI behavior.
- Writing ordinary application code, tests, documentation, and database queries.
- Implementing calculations such as P&L, win rate, drawdown, risk/reward, and trade statistics.

**These activities are not, by themselves, AI-model training.** The fact that the application is a software product, or that Claude helps write its source code, does not automatically mean that Yunix is training an AI model.

### B. Using Claude outputs to train another AI model

Anthropic's Usage Policy says users must not use Claude outputs to train an AI model without prior authorization. It gives model scraping and model distillation as examples.

Examples that require prior authorization include:
- Collecting Claude responses as a dataset to train another model.
- Fine-tuning or distilling a local or hosted model using Claude-generated outputs.
- Systematically scraping Claude outputs for model training.

Do not assume that using the API makes this training activity permitted. API access does not remove the Usage Policy restriction.

**Practical rule for Yunix:** Use Claude Code to help build ordinary product features. Do not use Claude-generated responses as training data for a separate model unless Anthropic has authorized that use.

Official source: [Anthropic Usage Policy](https://www.anthropic.com/legal/aup), especially “Do Not Abuse Our Platform.”

---

## 2. Which terms apply to Claude Code?

Anthropic's current Claude Code legal documentation identifies the applicable terms by the account or service used:

| Access method | Terms identified by Anthropic |
|---|---|
| Claude Free, Pro, Max, or Ultra subscription | Consumer Terms of Service |
| Claude Team or Enterprise | Commercial Terms of Service |
| Claude API key / Claude Console | Commercial Terms of Service |
| API through a supported cloud provider | The applicable commercial agreement |

An individual or hobbyist can use the Claude API; Anthropic says API use is governed by the Commercial Terms even when the API user is not a company.

**Important regional qualification:** The Consumer Terms page available at the time of this review expressly says that its displayed version applies to consumers resident in the EEA or Switzerland. Do not automatically apply every clause on that page to an account in Ethiopia. Check the exact terms accepted for your account and region. The Claude Code legal documentation still classifies Free, Pro, Max, and Ultra subscription use under Consumer Terms.

Official sources:
- [Claude Code — Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)
- [Consumer Terms of Service](https://www.anthropic.com/legal/consumer-terms)
- [Commercial Terms of Service](https://www.anthropic.com/legal/commercial-terms)
- [Can I use the Claude API for individual use?](https://support.claude.com/en/articles/8987200-can-i-use-the-claude-api-for-individual-use)

### A regional terms issue to verify

The Consumer Terms page currently visible at the official URL includes a “Non-commercial use only” clause, but its introductory scope says that version applies to consumers resident in the EEA or Switzerland. Because Yunix is being developed from Ethiopia, this review does **not** conclude that this specific clause governs your account. Check the regional agreement shown when you accepted the terms, or ask Anthropic Support to confirm whether your subscription may be used for development of a commercial software product.

Do not treat the absence of a confirmed answer as permission; get the applicable regional term confirmed if this affects your business.

---

## 3. Yunix development: practical risk classification

The following is a practical reading of the official restrictions, not an individual legal ruling from Anthropic.

| Yunix activity | Practical assessment |
|---|---|
| Trade journal, CRUD, local storage, database schema | Ordinary software development |
| P&L, win rate, drawdown, risk/reward, charts, analytics | Ordinary calculations and analytics |
| MT5 import/export, CSV/XLSX parsing | Ordinary software development |
| Dashboard, settings, onboarding, certificates, user interface | Ordinary software development |
| Rule-based metrics using fixed formulas | Generally distinct from an AI recommendation where the model exercises no judgment |
| Educational explanations of trading concepts | General educational content, not automatically personalized financial advice |
| AI summarizing a user's journal or explaining historical performance | Assess the exact output; avoid turning summaries into personalized investment recommendations |
| AI telling a user to buy, sell, hold, or allocate to a specific investment | High-risk financial recommendation under the Usage Policy when personalized |
| Using Claude outputs to train Yunix's own model | Requires prior authorization from Anthropic |

The Usage Policy expressly says it does not categorically prohibit an industry. It regulates the actual use case.

Official source: [Anthropic Usage Policy](https://www.anthropic.com/legal/aup).

---

## 4. Special care: Yunix's trading and finance features

This is the most important product-specific section.

### 4.1 The current Usage Policy's high-risk finance rule

The Usage Policy identifies a personalized recommendation to buy, sell, hold, or allocate among specific investment products—including securities, funds, digital assets, or annuities—as a high-risk AI recommendation.

Where Claude is used to provide such a recommendation, Anthropic requires:
1. **Qualified human review:** A qualified person must meaningfully review the recommendation and have authority to change it before it is delivered as advice or used for a decision.
2. **AI disclosure:** The affected individual must be clearly told that AI was used.

The qualified person remains responsible for the accuracy and appropriateness of the recommendation.

### 4.2 Listed exclusions

The Usage Policy says the high-risk recommendation requirements do not apply to certain related workflows, including:
- General information or education that does not apply investing concepts to the individual's circumstances.
- Internal drafting, research, summarization, or analysis that is not the ultimate recommendation delivered.
- Carrying out a decision a person has already made.
- Applying a fixed rule, formula, or algorithm where the model exercises no judgment about the individual.
- Business operations that do not advise or decide about a specific individual.

These are exclusions from the high-risk recommendation requirements, not blanket permission to ignore other terms or laws.

### 4.3 Consumer subscription caution

The Consumer Terms page reviewed for this guide contains a separate restriction against relying on consumer Claude Services, Materials, or Actions to buy or sell securities or to provide or receive advice about securities, commodities, derivatives, or other financial products.

That clause is distinct from the Usage Policy's high-risk requirements for commercial/API use. The Consumer Terms page's displayed version is expressly scoped to EEA/Swiss consumers, so confirm the terms applicable to your own account and region before treating this clause as controlling.

### 4.4 Practical design guidance for Yunix

Lower-risk product patterns:
- Show historical performance and statistics.
- Explain how a fixed formula was calculated.
- Let users record and review their own trades.
- Display user-defined strategies and risk parameters.
- Provide general trading education without telling a specific user what investment to buy or sell.

Features needing careful review:
- “You should buy EURJPY now.”
- “Hold this position until this price.”
- “Allocate 20% of your account to this instrument.”
- Personalized AI trade plans that recommend a specific investment action.

Do not assume that adding a disclaimer alone satisfies the Usage Policy's qualified-human-review and AI-disclosure requirements.

Official source: [Usage Policy — High-risk Use Case Requirements](https://www.anthropic.com/legal/aup).

---

## 5. Authentication and integrating Claude into Yunix

There is a difference between using Claude Code yourself to develop Yunix and building a Yunix feature that sends end-user requests to Claude.

### If you are developing Yunix with Claude Code

Use Claude Code through the authentication method permitted for your own plan. Do not share subscription credentials or API keys with other people.

### If Yunix itself calls Claude

Anthropic's Claude Code legal documentation says developers building products or services that interact with Claude's capabilities—including through the Agent SDK—should use an API key from Claude Console or a supported cloud provider.

Do not:
- Add a “Log in with Claude” feature that uses Claude.ai subscription authentication for Yunix users.
- Route Yunix users' requests through your personal Free, Pro, Max, or Ultra subscription credentials.
- Collect, store, or intermediate users' Claude.ai credentials or session tokens.
- Resell or proxy Claude access through an unauthorized arrangement.

The Commercial Terms expressly contemplate customers using the API to power products and services for their own users, subject to the terms and Usage Policy.

Official sources:
- [Claude Code — Authentication and credential use](https://code.claude.com/docs/en/legal-and-compliance)
- [Commercial Terms of Service](https://www.anthropic.com/legal/commercial-terms)

### If Yunix ever runs Claude Code inside its own product

This is a different deployment model from simply using Claude Code during development. Anthropic says preinstalling or running Claude Code in another product or service requires agreement to the Commercial Terms and compliance with specific conditions. The Claude Code binary must remain unmodified, and end users must authenticate under their own permitted credentials; Yunix must not resell or intermediate their usage.

---

## 6. Data, outputs, and model-training settings

### Consumer subscription use

The Consumer Terms say Anthropic may use Materials to provide, maintain, and improve its services, including training models, unless the user opts out through account settings. The terms also describe exceptions for materials submitted as feedback and materials flagged for safety review.

Anthropic's published explanation says the model-improvement setting applies to Free, Pro, and Max accounts, including Claude Code sessions associated with those accounts. Confirm the current options in your account settings.

### Commercial/API use

The Commercial Terms state that Anthropic may not train models on Customer Content from the Services. They also separately address feedback, so do not assume that sending feedback is the same as ordinary service content.

### Output ownership

- Consumer Terms: subject to compliance with the terms, Anthropic assigns to the user its rights, if any, in outputs.
- Commercial Terms: the customer retains rights to inputs and owns outputs, to the extent permitted by applicable law and subject to the terms.

Output ownership does **not** override the separate Usage Policy restriction on using Claude outputs to train another AI model without prior authorization.

Official sources:
- [Consumer Terms of Service](https://www.anthropic.com/legal/consumer-terms)
- [Commercial Terms of Service](https://www.anthropic.com/legal/commercial-terms)
- [Anthropic explanation of consumer model-training settings](https://www.anthropic.com/news/updates-to-our-consumer-terms)

---

## 7. Automation, scripts, and usage limits

Do not treat “automation” as one single rule.

- The Consumer Terms restrict access through automated or non-human means such as bots or scripts, except when accessing through an Anthropic API key or where Anthropic explicitly permits it.
- API use is governed by the Commercial Terms and Usage Policy.
- Pro, Max, and Ultra advertised limits assume ordinary individual use of Claude Code and the Agent SDK.
- The Usage Policy separately prohibits abusive platform activity, including coordinated accounts used to evade detection or safeguards, and unauthorized reselling or proxying.

The original guide's blanket statement “no bulk or scripted generation except through the API” is too broad as a summary of the actual text. The safer approach is to use supported authentication and documented interfaces, respect plan and rate limits, and never use automation to evade safeguards or collect outputs for unauthorized model training.

Official sources:
- [Consumer Terms of Service](https://www.anthropic.com/legal/consumer-terms)
- [Claude Code — Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)
- [Usage Policy](https://www.anthropic.com/legal/aup)

---

## 8. Branding and product references

If Yunix merely uses Claude Code during development, there is no reason to put Anthropic or Claude branding into Yunix.

If Yunix ever distributes or runs Claude Code as part of its product:
- Do not modify the Claude Code binary.
- Do not use Anthropic or Claude Code as Yunix's product, feature, or company name, or in Yunix's logo.
- Do not imply that Anthropic built, endorses, or partners with Yunix.
- Anthropic's documentation permits accurate plain-text statements that a product has Claude Code preinstalled or runs Claude Code, subject to its terms and trademark rules.

Official source: [Claude Code — Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance).

---

## 9. Supported regions

Anthropic's Supported Regions Policy effective November 12, 2026 lists Ethiopia as a supported country.

The policy also restricts use by:
- People physically located in unsupported regions.
- Entities incorporated or headquartered in unsupported regions.
- Entities majority-owned or controlled by persons or entities in unsupported regions.

Check the current policy whenever location, company structure, or service access changes. A country appearing on the list does not override other account, payment, export-control, or legal requirements.

Official source: [Supported Regions Policy](https://www.anthropic.com/legal/supported-regions).

---

## 10. If Claude Code refuses or blocks a legitimate development task

Anthropic states that real-time safeguards may block or limit an output, and that encountering a block does not by itself mean the user violated the Usage Policy.

Recommended response:
1. Stop the blocked operation; do not attempt to bypass the safeguard.
2. Save the exact refusal or error text.
3. Record the prompt, the relevant file or feature, the intended legitimate purpose, and what happened immediately before the block.
4. Review the applicable policy section.
5. If the block appears mistaken, use the product's report/feedback mechanism or contact Anthropic Support.
6. Explain the task accurately and narrowly. Do not disguise the purpose, hide context, or use alternate accounts or tools to evade enforcement.

A clear, accurate development request can explain:
- Yunix is a trading journal and analytics application.
- The task is ordinary application engineering (for example, local persistence, UI, testing, or data visualization).
- No Claude outputs are being collected to train or distill another AI model.
- The task is not asking Claude to make a personalized investment recommendation, unless that is genuinely the feature being developed.

This wording is a factual explanation, not a technique to defeat a safeguard. If the actual feature falls under a restriction, do not rephrase it to conceal that fact.

Official source: [Anthropic Usage Policy](https://www.anthropic.com/legal/aup).

---

## 11. Yunix pre-flight checklist

Before a Claude Code development session:

- [ ] I know whether I am using a subscription login or an API key.
- [ ] I have checked the terms that apply to my account and region.
- [ ] I am asking for ordinary software development, debugging, or analysis—not unauthorized model training.
- [ ] I am not collecting Claude outputs to train, fine-tune, or distill another model without prior authorization.
- [ ] I am not asking Claude to reproduce, reverse engineer, or duplicate Claude or another Anthropic service.
- [ ] I am not sharing my account credentials or API key.
- [ ] Any automation uses permitted authentication and does not evade limits or safeguards.
- [ ] Any Yunix feature that provides personalized investment recommendations has been reviewed against the finance requirements.
- [ ] If Yunix calls Claude for end users, it uses an approved API/provider arrangement rather than my personal subscription credentials.
- [ ] If a refusal occurs, I preserve the exact message and do not attempt to bypass the safeguard.

---

## 12. Official sources checked

All links below are Anthropic or official Claude documentation:

1. [Claude Code — Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)
2. [Anthropic Usage Policy — effective November 12, 2026](https://www.anthropic.com/legal/aup)
3. [Consumer Terms of Service](https://www.anthropic.com/legal/consumer-terms)
4. [Commercial Terms of Service](https://www.anthropic.com/legal/commercial-terms)
5. [Supported Regions Policy — effective November 12, 2026](https://www.anthropic.com/legal/supported-regions)
6. [Anthropic Legal Center](https://www.anthropic.com/legal)
7. [Anthropic's explanation of consumer model-training settings](https://www.anthropic.com/news/updates-to-our-consumer-terms)
8. [Can I use the Claude API for individual use?](https://support.claude.com/en/articles/8987200-can-i-use-the-claude-api-for-individual-use)

**Review date:** November 29, 2026. Re-check the official pages for changes before making product, account, or legal decisions.
