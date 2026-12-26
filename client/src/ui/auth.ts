import { h, clear } from "./dom";
import { account, type Profile } from "../net/account";

type Tab = "login" | "create" | "key";
export type AuthOutcome = { guest: true } | { guest: false; profile: Profile };

/** Full-screen sign-in gate shown before the hub: Login / Create account / Use key, plus guest play. */
export class AuthScreen {
  readonly el = h("div", { class: "auth hidden", role: "dialog", "aria-modal": "true", "aria-label": "Account sign in" });
  private tab: Tab = "login";
  private busy = false;
  private err = "";
  private resolve: ((o: AuthOutcome) => void) | null = null;
  private reveal: { key: string; profile: Profile } | null = null;
  /** when set, the panel was opened to upgrade an existing guest: the key is sent with /api/register */
  private guestKey = "";
  private draftUser = "";
  private draftKey = "";

  show(guestKey = ""): Promise<AuthOutcome> {
    this.tab = guestKey ? "create" : "login"; this.reveal = null; this.busy = false; this.err = "";
    this.guestKey = guestKey; this.draftUser = ""; this.draftKey = "";
    this.el.classList.remove("hidden");
    this.render();
    return new Promise((res) => { this.resolve = res; });
  }

  private done(o: AuthOutcome) { this.el.classList.add("hidden"); this.resolve?.(o); this.resolve = null; this.reveal = null; this.guestKey = ""; this.draftUser = ""; this.draftKey = ""; }

  private async submit(fn: () => ReturnType<typeof account.login>) {
    if (this.busy) return;
    this.busy = true; this.err = ""; this.render();
    const r = await fn();
    this.busy = false;
    if ("error" in r) { this.err = r.error; this.render(); return; }
    if (r.accountKey) { this.reveal = { key: r.accountKey, profile: r.profile }; this.render(); return; }
    this.done({ guest: false, profile: r.profile });
  }

  private render() {
    clear(this.el);
    const box = h("section", { class: "authbox px" });
    this.el.append(box);
    box.append(h("div", { class: "logo auth-logo" }, h("span", { class: "l1" }, "STRATUM"), h("span", { class: "l2" }, "ZERO")));
    if (this.reveal) { this.renderKey(box, this.reveal); return; }

    const tabs = h("nav", { class: "tabs", role: "tablist" });
    const mk = (id: Tab, label: string) => h("button", { class: `tab${this.tab === id ? " on" : ""}`, type: "button", role: "tab", "aria-selected": String(this.tab === id), on: { click: () => { this.tab = id; this.err = ""; this.render(); } } }, label);
    tabs.append(mk("login", "Login"), mk("create", "Create account"), mk("key", "Use key"));
    box.append(tabs);

    const user = h("input", { class: "inp", type: "text", id: "auth-user", maxLength: 20, placeholder: "Username", autocomplete: "username", spellcheck: false, autocapitalize: "off", value: this.draftUser }) as HTMLInputElement;
    user.addEventListener("input", () => { this.draftUser = user.value; });
    const pass = h("input", { class: "inp", type: "password", id: "auth-pass", maxLength: 128, placeholder: this.tab === "create" ? "Password (optional, 8+ chars)" : "Password", autocomplete: this.tab === "create" ? "new-password" : "current-password" }) as HTMLInputElement;
    const key = h("input", { class: "inp", type: "text", id: "auth-key", maxLength: 128, placeholder: "sz-...", autocomplete: "off", spellcheck: false, autocapitalize: "off", value: this.draftKey }) as HTMLInputElement;
    key.addEventListener("input", () => { this.draftKey = key.value; });
    const go = () => {
      this.draftUser = user.value;
      this.draftKey = key.value;
      if (this.tab === "login") void this.submit(() => account.login(user.value.trim(), pass.value));
      else if (this.tab === "create") void this.submit(() => account.register(user.value.trim(), pass.value, this.guestKey || undefined));
      else void this.submit(() => account.keyLogin(key.value.trim()));
    };
    for (const i of [user, pass, key]) i.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });

    const body = h("div", { class: "authbody" });
    if (this.tab === "key") body.append(h("p", { class: "blurb" }, "Paste the account key you saved when you created your account."), key);
    else {
      body.append(h("label", { class: "field" }, h("span", null, "Username"), user), h("label", { class: "field" }, h("span", null, "Password"), pass));
      if (this.tab === "create") body.append(h("p", { class: "hint" }, "A recovery key is generated for you either way. Without a password, that key is the only way back in."));
    }
    if (this.err) body.append(h("div", { class: "autherr", role: "alert" }, this.err));
    body.append(
      h("button", { class: "btn primary big", type: "button", disabled: this.busy, on: { click: go } },
        this.busy ? "Working..." : this.tab === "login" ? "Login" : this.tab === "create" ? "Create account" : "Login with key"),
    );
    box.append(body);

    const guest = h("div", { class: "authguest" });
    guest.append(
      h("button", { class: "btn small", type: "button", on: { click: () => this.done({ guest: true }) } }, "Continue as guest"),
      h("p", { class: "warn" }, this.guestKey ? "Create an account to keep what you earned as a guest." : "Guests keep cash and upgrades on this device only."));
    box.append(guest);
    queueMicrotask(() => (this.tab === "key" ? key : user).focus({ preventScroll: true }));
  }

  private renderKey(box: HTMLElement, r: { key: string; profile: Profile }) {
    let copyBtn!: HTMLButtonElement;
    let copyTimer = 0;
    const copy = async () => {
      try { await navigator.clipboard.writeText(r.key); } catch {
        const t = h("textarea", { value: r.key, style: { position: "fixed", opacity: "0" } }); document.body.append(t); t.select(); try { document.execCommand("copy"); } catch { /* ignore */ } t.remove();
      }
      clearTimeout(copyTimer);
      copyBtn.textContent = "Copied"; copyTimer = window.setTimeout(() => { copyBtn.textContent = "Copy"; copyTimer = 0; }, 1200);
    };
    const download = () => {
      const blob = new Blob([`STRATUM ZERO account key\nUsername: ${account.username}\nKey: ${r.key}\n\nKeep this file private. Anyone with the key can log in as you.\n`], { type: "text/plain" });
      const a = h("a", { href: URL.createObjectURL(blob), download: "stratum-zero-account-key.txt" });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    let saved = false;
    const confirmBtn = h("button", { class: "btn primary big", type: "button", disabled: true, on: { click: () => this.done({ guest: false, profile: r.profile }) } }, "I saved it - continue");
    const chk = h("input", { type: "checkbox", id: "auth-saved" });
    chk.addEventListener("change", () => { saved = chk.checked; confirmBtn.disabled = !saved; });
    box.append(h("div", { class: "authbody" },
      h("div", { class: "rtitle" }, "ACCOUNT CREATED"),
      h("p", { class: "warn" }, "This is your account key. It is shown ONCE and cannot be recovered. Save it somewhere safe."),
      h("code", { class: "keybox", id: "auth-keybox" }, r.key),
      h("div", { class: "row" },
        (copyBtn = h("button", { class: "btn small", type: "button", on: { click: () => void copy() } }, "Copy")),
        h("button", { class: "btn small", type: "button", on: { click: download } }, "Download .txt")),
      h("label", { class: "chk" }, chk, h("span", null, "I have saved my key")),
      confirmBtn));
  }
}
