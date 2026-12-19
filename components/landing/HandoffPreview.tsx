"use client";

import { useState } from "react";
import s from "./landing.module.css";

export default function HandoffPreview() {
  const [inbox, setInbox] = useState(false);
  return (
    <div className={s.caseFile} data-ui aria-label="Sample handoff">
      <div className={s.caseChat}>
        <h3>Customer chat</h3>
        <p className={s.caseQuestion}>“I see two posted charges. Can someone check?”</p>
        <p className={s.caseResponse}>Two posted charges need a billing review. I can pass this conversation to the team.</p>
        <button type="button" className={s.caseLink} onClick={() => setInbox(!inbox)} aria-controls="handoff-case">
          {inbox ? "Reset example" : "Preview the handoff"} <span aria-hidden="true">{inbox ? "↺" : "→"}</span>
        </button>
      </div>
      <div className={s.caseInbox}>
        <h3>Team inbox</h3>
        <div id="handoff-case" aria-live="polite" aria-atomic="true">
          {inbox ? (
            <div className={s.turn}>
              <p className={s.caseStatus}>Billing · Needs review</p>
              <p className={s.caseSubject}>Possible duplicate charge</p>
              <dl className={s.caseFacts}>
                <div><dt>Visitor</dt><dd>“I see two posted charges. Can someone check?”</dd></div>
                <div><dt>Assistant</dt><dd>Offered a billing review and handed over the conversation.</dd></div>
              </dl>
            </div>
          ) : (
            <div className={s.idle}>
              <span aria-hidden="true"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h16l2 8v5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-5l2-8Zm-2 8h6l2 3h4l2-3h6" /></svg></span>
              <p>The conversation appears here once it’s handed off.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
