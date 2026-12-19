"use client";

import { useState } from "react";
import { BrandMark } from "@/components/Field";
import s from "./landing.module.css";

const examples = [
  {
    label: "Returns",
    question: "Can I return a purifier I already tried?",
    answer: "Yes. If you bought it directly from Alderwake, start the return within 30 calendar days of delivery. Send it back clean, with its original accessories.",
    title: "Returns and refunds",
    code: "RET-01",
    page: 5,
    quote: [
      { text: "For eligible items purchased from the Alderwake store, start a return within " },
      { text: "30 calendar days of delivery.", highlight: true },
      { text: " Lumen A3 and Mistral H2 devices may be opened and tested indoors if they are clean and returned with their original accessories." },
    ],
  },
  {
    label: "Tracking",
    question: "Why does my tracking still say “label created”?",
    answer: "The label can be ready before the carrier scans the parcel. Allow up to 48 hours after your shipment email for the first update.",
    title: "Shipping and delivery",
    code: "SHP-03",
    page: 4,
    quote: [
      { text: "A tracking number can appear before the first carrier scan. Allow " },
      { text: "up to 48 hours", highlight: true },
      { text: " after the shipment email for tracking to update." },
    ],
  },
  {
    label: "Address",
    question: "I ordered ten minutes ago. Can I change the address?",
    answer: "You can request a change within 30 minutes of checkout, as long as your order hasn’t entered packing yet.",
    title: "Orders and payment",
    code: "ORD-03",
    page: 3,
    quote: [
      { text: "Customers have 30 minutes after checkout to request cancellation or an address change, and " },
      { text: "the options close earlier if the order enters Packing.", highlight: true },
    ],
  },
  {
    label: "Refunds",
    question: "My return arrived today. When will I see the refund?",
    answer: "Allow up to 5 business days for inspection. After that, it can take another 3 to 7 business days to reach your original payment method.",
    title: "Returns and refunds",
    code: "RET-03",
    page: 5,
    quote: [
      { text: "After a return arrives, allow up to " },
      { text: "5 business days for inspection", highlight: true },
      { text: ", then 3 to 7 business days for the refund to appear on the original payment method." },
    ],
  },
] as const;

export default function SupportPreview() {
  const [selected, setSelected] = useState(0);
  const example = examples[selected];
  return (
    <section id="demo" className={s.folio} aria-label="Interactive assistant demo" data-ui>
      <div className={s.folioHead}>
        <h2><BrandMark size={20} /> Assistant demo</h2>
        <span>Sample workspace</span>
      </div>
      <div className={s.sheet}>
        <div className={s.topics} role="group" aria-label="Choose a sample question">
          {examples.map((item, index) => (
            <button type="button" key={item.label} aria-pressed={index === selected} onClick={() => setSelected(index)}>
              {item.label}
            </button>
          ))}
        </div>
        <div className={s.exchange} aria-live="polite" aria-atomic="true">
          <div key={example.code} className={s.turn}>
            <p className={s.question}>{example.question}</p>
            <div className={s.byline}><BrandMark size={18} />SupportAI</div>
            <p className={s.answer}>{example.answer}</p>
            <figure className={s.excerpt}>
              <figcaption><span>Handbook excerpt</span><span>{example.code}</span></figcaption>
              <blockquote>
                “{example.quote.map((segment) => (
                  "highlight" in segment
                    ? <mark key={segment.text}>{segment.text}</mark>
                    : segment.text
                ))}”
              </blockquote>
              <a
                href={`/samples/alderwake-handbook.pdf#page=${example.page}`}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open ${example.title}, page ${example.page} of the sample handbook in a new tab`}
              >
                {example.title} · p. {example.page} <span aria-hidden="true">↗</span>
              </a>
            </figure>
          </div>
        </div>
      </div>
      <div className={s.folioFoot}>
        <span>Alderwake Home · Sample handbook</span>
        <button type="button" onClick={() => setSelected((index) => (index + 1) % examples.length)}>
          Next question <span aria-hidden="true">→</span>
        </button>
      </div>
    </section>
  );
}
