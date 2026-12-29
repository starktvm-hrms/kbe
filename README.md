# Kerala Blog Express portal

Tracks Kerala Blog Express editions: tasks counted back from the trip date, creators, visas, flights, budget, itinerary, paid campaign, risks and contacts.

A static site (GitHub Pages) with its data in Supabase, behind a login. **This repository is public: never commit campaign data, budgets, contacts or passwords.**

| File | What it does |
|---|---|
| `index.html`, `app.js` | The portal's page and screens |
| `backend.js` | Sign-in, saving, live updates, people and roles |
| `config.js` | Supabase address and publishable key (safe to be public) |
| `supabase/migrations` | Tables and access rules |
| `supabase/functions/members` | Lets an admin add and remove people |

## Roles

Viewers read everything except contacts. Editors change the plan. Admins also manage people.

## First admin

In the Supabase dashboard open **Authentication > Users > Add user > Create new user**, enter an email and password and keep **Auto Confirm User** ticked. The first account added this way becomes the admin, who adds everyone else from **People** in the portal.
