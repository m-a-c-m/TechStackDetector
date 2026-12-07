# 🧩 Tech Stack Detector — Free Online Tool

**Free Tech Stack Detector.** Enter a website address and see the frameworks, servers, CDNs, CMS platforms and libraries it is built with, read from the HTTP headers and the page markup. No sign-up, no ads, no API key required.

🌐 **Live demo:** [miguelacm.es/tools/tech-stack-detector](https://miguelacm.es/tools/tech-stack-detector)

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss)](https://tailwindcss.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

---

## ✨ Features

- **🧩 Stack detection:** Recognizes servers (Nginx, Apache, LiteSpeed, OpenResty), CDNs and hosting (Cloudflare, Vercel, Netlify, Fastly, CloudFront), frameworks (Next.js, Nuxt, Gatsby, Remix, Vue, Angular, Laravel) and CMS platforms (WordPress, Shopify, Webflow, Wix, Squarespace, Ghost, Drupal, Joomla, PrestaShop, Magento).
- **📜 Markup scan:** Reads script sources, `generator` meta tags and framework markers from the HTML. Comments are ignored, and text that only mentions a name does not count as a match.
- **📊 Analytics, libraries and security:** Flags common analytics tools (Google Analytics, Tag Manager, Hotjar, Clarity…), libraries (jQuery, Bootstrap, Tailwind CSS, GSAP…), payment widgets (Stripe, PayPal) and captchas (reCAPTCHA, hCaptcha, Turnstile).
- **🔒 Safe fetching:** Requests are made from the server. Private and internal addresses are blocked, DNS is pinned to the validated IP, and every redirect is checked.
- **⚡ Fair usage:** Rate limited to 5 requests per minute per client.
- **📦 Embeddable:** Use it as an iframe on any website.
- **📖 Open source:** MIT license, use it freely.

---

## 🚀 Quick start

```bash
git clone https://github.com/m-a-c-m/TechStackDetector.git
cd TechStackDetector
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000), type a website address (for example `https://example.com`) and press **Detect**.

You can also call the API directly:

```bash
curl "http://localhost:3000/api/tech-stack?url=https://example.com"
```

The response lists the final address after redirects, the HTTP status and each detected technology with its category and confidence.

### Environment variables (optional)

```env
NEXT_PUBLIC_SITE_URL=https://miguelacm.es/tools/tech-stack-detector
NEXT_PUBLIC_EMBED_URL=https://miguelacm.es/embed/tech-stack-detector
```

---

## ⚠️ Limits

Detection is heuristic. It works from the response headers and the HTML returned by the server, without running JavaScript, so single-page apps that inject their markup later may show fewer results. Sites can also hide or change these signals, so treat the list as a best estimate.

---

## 📦 Embed on your website

```html
<iframe
  src="https://miguelacm.es/embed/tech-stack-detector"
  width="100%"
  height="700"
  style="border:none;border-radius:12px;"
  title="Tech Stack Detector — miguelacm.es"
  loading="lazy"
></iframe>
```

### Link with attribution (recommended for backlink)

```html
<a href="https://miguelacm.es/tools/tech-stack-detector" target="_blank" rel="noopener">
  Tech Stack Detector — free tool by MACM
</a>
```

> 💡 The link option generates a real backlink that benefits the project.

---

## 🛠 Tech Stack

| Technology | Version | Purpose |
|---|---|---|
| [Next.js](https://nextjs.org) | 16 | React framework + API routes |
| [TypeScript](https://www.typescriptlang.org) | 5 | Type safety |
| [Tailwind CSS](https://tailwindcss.com) | 4 | Styling |
| [Zod](https://zod.dev) | 4 | Input validation |

---

## 📄 License

MIT © [Miguel Ángel Colorado Marin (MACM)](https://miguelacm.es)

Built by **[MACM](https://miguelacm.es)** — Full Stack Developer & Cybersecurity Specialist from Guadalajara, Spain.

- 🌐 Portfolio: [miguelacm.es](https://miguelacm.es)
- 💼 LinkedIn: [linkedin.com/in/macm](https://www.linkedin.com/in/macm/)
- 🐙 GitHub: [github.com/m-a-c-m](https://github.com/m-a-c-m)
