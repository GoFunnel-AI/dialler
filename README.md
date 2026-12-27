# License & Scale CRM

The screens of License & Scale CRM, and the dialer that opens inside it. React, Vite, TypeScript and Tailwind.

This repo has no server code and no secret keys. The backend answers everything under `/api/`; `vercel.json` says where it is.

## Run it

```bash
npm install
cp .env.example .env   # then fill it in
npm run dev
```

Open http://127.0.0.1:5173.

## Check it

```bash
npm run build   # type check and production build
npm test        # unit tests
```

## What's where

- `src/components/`: the pages. `DialerFrame.tsx` is the dialer, where all calls happen
- `src/lib/`: lists, calendar, calls, and `serverApi.ts`, which talks to the backend
- `src/state/`: sign-in and the CRM's records, live from Supabase

The dialer only opens on websites on its allowed list, so a new web address has to be added there first.
