<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# The guide to this website

This is one person's own website: a sales page, a checkout with an order bump, two offers after the purchase, a members area with an app, and an admin. This file says where each thing is and how each kind of change is made. Read it before you change anything, and follow it.

## How a change goes live

1. The owner says what they want. Claude writes it as a task file in the folder `tasks`. Cursor carries the task out in this folder.
2. Cursor commits and pushes to the branch `main`. The website publishes itself from that push, in a few minutes.
3. The change is checked on the live website, at its own address.

The website is never started on this computer. Its keys are kept at Vercel and are not in this folder, so `npm run dev`, a preview or a local server would only show an error. Do not start one, and do not open a browser to look at the work.

The check before a push is `npx tsc --noEmit`: no errors.

The folder `tasks` is not part of the website. Leave it out of every commit.

Never put a key, a password or any other secret in a file.

## Where each thing is

| What | Where |
| --- | --- |
| The site's name, the support address, the business's name and address | `kit.config.ts` |
| Which sales page visitors get: with the video, the same in dark, or the letter | `kit.config.ts`, `salesPage` |
| The products: name, description, picture, price | `kit.products.json` |
| The sales page's words, bonuses and pictures | `app/sales-page/template-sales-page.tsx` |
| The comments under the sales page's video | `app/sales-page/comments-data.ts` |
| The video's place on the sales page and on the offers | `app/sales-page/template-player.tsx` |
| The two offers after the purchase: their words and pictures | `lib/sales/template-upsells.ts` |
| The order bump on the checkout | its description in `kit.products.json` |
| The thank-you page | `app/thank-you/page.tsx` |
| The members area: each product's card, videos and downloads | `lib/members/product-content.ts` |
| The one line a member sees under each product's name | `lib/products/member-catalog.ts` |
| Files members download | the folder `downloads` |
| The app | `app/members/app/` |
| The welcome email | `lib/email/welcome-email.ts` |
| The privacy, terms and refund pages | `app/privacy`, `app/terms`, `app/refund-policy` |
| Pictures | the folder `public` |
| Colors and type | `app/globals.css` |
| The design rules | `.cursor/rules/design.mdc` |
| The admin's pages | `app/admin` |
| The database's structure | `supabase/migrations` |

## The products

The website sells four products. Each has a fixed key, and the key never changes:

- `main-product`: what the sales page sells.
- `order-bump`: the extra offered on the checkout.
- `upsell-1` and `upsell-2`: the two offers after the purchase.

To change a product's name, description, picture or price, change `kit.products.json` and nothing else. A price is in dollars. For the two offers, `offerPrice` is what the offer after the purchase charges, and `price` is the regular price: what a member pays who buys it later in the members area. A picture is an address under `public`, such as `/template/product-main.svg`.

At the next deploy the website brings its Stripe account and its database in line with that file by itself (`scripts/kit-stripe.mjs`). So:

- Never change a product or a price in Stripe's dashboard, and never write to the tables `products` or `product_prices` by hand. The file wins at the next deploy.
- A new amount gets a new price in Stripe. The old one stays there and is not used.
- This works on the test account the website starts on, and on the owner's own Stripe account once it is connected. Each time the website is published, it makes its products in the account it is on. Connecting the owner's account is its own step: Go live.

The words that sell a product are not in that file. The sales page's are in `app/sales-page/template-sales-page.tsx`, the offers' in `lib/sales/template-upsells.ts`. When a product's name or price changes, read those two files for places that say the old name or the old price in words, and change them too. One of them is the crossed-out regular price on each offer's page: it is written out in `lib/sales/template-upsells.ts`, as `regularAmount`.

What a member gets after buying is in `lib/members/product-content.ts`: for each key the card's picture, the videos and the downloads. A video is the address its video service gives for embedding. A download is a file in the folder `downloads`.

## The app

The app is the page `app/members/app/page.tsx`. The call `await requireFireAppAccessOrSubscribe();` stays the first line of that page. The app's own files go in `app/members/app/`. Its name and the line under it are in `lib/members/product-content.ts`, the entry `"app"`.

When the app has to remember something for each member, add one new file in `supabase/migrations`, numbered after the last one. The deploy applies it by itself (`scripts/kit-migrate.mjs`). Each member reads and changes only their own rows.

## How it has to look

Follow `.cursor/rules/design.mdc`. In short:

- Use the colors and type the website already has, from `app/globals.css`. Do not bring in new ones.
- Every button is a filled block of color with its words on it. No outlined buttons.
- Every piece of text meets the W3C's rule for contrast: at least 4.5 to 1 against what is behind it, and 3 to 1 for large text.
- It has to work on a phone. Nothing runs past the edge of its card on a narrow screen.
- One clear title for each part of a page. No filler sentences.

## What stays as it is

Unless the task says so, do not change the checkout, the payment and webhook code under `app/api`, the sign-in, or the admin. They are finished and proven, and a small change there can stop the website from taking orders.

## What is not in this folder

The domain, the plans at Vercel, Supabase, Stripe and Resend, and the payouts at Stripe are kept in the owner's accounts. Claude changes those in its own browser, with the owner signed in, after the owner's yes.

Signing in with Google is off (`googleSignIn` in `kit.config.ts`). Turning it on needs a setup at Google and at Supabase first.
