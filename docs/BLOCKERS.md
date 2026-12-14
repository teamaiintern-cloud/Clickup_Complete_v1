# External blockers

These items stay undelivered because the environment has no provider credentials. The screens and saved preferences are real.

- Live video and screen-share media are not connected. SyncUp shows invite, mute, and screen-share controls and does not render a live video stream. `TURN_URL`, `TURN_KEY`, and `SFU_KEY` are absent.
- Live email is not sent. Notification email preferences save in `user_workspace_settings`. `SMTP_HOST` and `RESEND_API_KEY` are absent.
- Live browser push is not delivered. The push preference saves. `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are absent.
- Live AI is not called. `/api/ai/summarize` and `/api/ai/chat` return a short reply labeled `sample, no API key` because `OPENAI_API_KEY`, `AI_API_KEY`, and `ANTHROPIC_API_KEY` are absent. The summarize route only reads a task the signed-in user can already read.
- The plan switcher stores Free, Core, Business, or Enterprise. It does not charge a card.
- SAML and SCIM are not connected.
