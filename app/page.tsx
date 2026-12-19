import Link from "next/link";
import { BrandMark } from "@/components/Field";
import ThemeToggle from "@/components/ThemeToggle";
import SupportPreview from "@/components/landing/SupportPreview";
import HandoffPreview from "@/components/landing/HandoffPreview";
import s from "@/components/landing/landing.module.css";

function Wordmark() {
  return <Link href="/" className={s.wordmark} aria-label="SupportAI home"><span><BrandMark size={22} /></span>SupportAI</Link>;
}

export default function Home() {
  return (
    <div className={s.page}>
      <a className={s.skip} href="#main">Skip to content</a>
      <header className={s.header}>
        <div className={s.nav}>
          <Wordmark />
          <nav aria-label="Main navigation" className={s.sectionNav}>
            <a href="#demo">Assistant demo</a>
            <a href="#handoffs">Human handoff</a>
          </nav>
          <div className={s.account}>
            <ThemeToggle />
            <Link href="/login" className={s.login}>Sign in</Link>
            <Link href="/signup" className={s.navAction}>Create workspace</Link>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <div className={s.hero}>
          <div className={s.intro}>
            <h1>Answers with<br />receipts.</h1>
            <p>AI customer support that answers from your docs, shows its sources, and passes the conversation to your team when a customer needs a person.</p>
            <div className={s.actions}>
              <Link href="/signup" className={s.primary}>Create workspace <span aria-hidden="true">→</span></Link>
              <a href="#demo" className={s.textLink}>Try the demo <span aria-hidden="true">↘</span></a>
            </div>
          </div>
          <SupportPreview />
        </div>
        <section className={s.handoffs} id="handoffs" aria-labelledby="handoff-heading">
          <div className={s.handoffLayout}>
            <div className={s.handoffCopy}>
              <h2 id="handoff-heading">Let a human take it from here.</h2>
              <div>
                <p>When a policy can only answer part of the question, give the customer a way to reach your team. The conversation follows them into your inbox.</p>
                <a className={s.darkLink} href="/samples/alderwake-handbook.pdf#page=3" target="_blank" rel="noreferrer">Read the sample billing policy <span aria-hidden="true">↗</span></a>
              </div>
            </div>
            <HandoffPreview />
          </div>
        </section>
        <section className={s.start} aria-labelledby="start-heading">
          <div>
            <h2 id="start-heading">Start with one PDF.</h2>
            <p>Upload a guide, test a question, then add the chat widget to your site.</p>
          </div>
          <Link href="/signup" className={s.primary}>Create workspace <span aria-hidden="true">→</span></Link>
        </section>
      </main>
      <footer className={s.footer}><div><Wordmark /><span>© {new Date().getFullYear()} SupportAI</span><Link href="/login">Sign in</Link></div></footer>
    </div>
  );
}
