# Project brief — FusionRelay demo document

**Owner:** Example team · **Status:** Draft · **Length:** 1 page

This is a sample Markdown document. It loads in the side panel when you click the document card in chat.

## Goal

Give a small team one place to send AI requests. Keep it simple to run and easy to check.

## What we need

1. **One key** for every model provider.
2. **Automatic failover** when a key or model stops working.
3. **Clear logs** that show which route answered and why.
4. **A live preview** for pages, images, PDFs, and links.

## Plan

| Step | Work | Result |
| --- | --- | --- |
| 1 | Add provider keys | Requests reach real models |
| 2 | Turn on rotation | Rate limits hurt less |
| 3 | Run the bench | You see pass or fail per check |

## Risks

- **Rate limits:** use more than one key per provider.
- **Cost:** set a budget and watch the usage log.
- **Bad output:** keep the Preview card so you can check results fast.

> Keep the first version small. Measure it with real requests. Then add more.

## Next step

Open the chat and ask for a sample index.html page, an image, a PDF, a document, or a site link. Each one shows as an inline preview card. Click the card to open it in the side panel.
