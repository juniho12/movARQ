# mov ARQ. (MVP)

Plataforma onde um arquiteto faz upload de **1 a 5 fotos** de um ambiente e
recebe um **vídeo curto com movimento de câmera cinematográfico** gerado por IA,
preservando a fidelidade das imagens.

- **Single** (1 foto): ~8s com um preset de movimento (dolly / travelling / drone).
- **Tour** (2–5 fotos, ordenadas): N−1 trechos (foto[i]→foto[i+1]) gerados e
  juntados num percurso contínuo pelo ambiente.

A especificação completa está em [`BUILD.md`](./BUILD.md).

## Stack

- **Frontend:** React + Vite + TypeScript + Tailwind CSS, `react-router-dom`.
- **Backend:** Supabase — Auth, Postgres (RLS), Storage, Edge Functions (Deno), Realtime.
- **Geração de vídeo:** [fal.ai](https://fal.ai) (`@fal-ai/client`, **só** nas Edge Functions).

## Pré-requisitos

- Node 20+
- [Supabase CLI](https://supabase.com/docs/guides/cli) (`npx supabase`)
- Um projeto Supabase na nuvem
- Uma **API key do fal.ai** (https://fal.ai/dashboard/keys)

## 1. Frontend (`.env`)

Copie `.env.example` para `.env` e preencha (valores **públicos** — apenas URL + anon key):

```
VITE_SUPABASE_URL=https://<ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key>
```

```bash
npm install
npm run dev          # http://localhost:5173
```

## 2. Banco de dados

As migrations em `supabase/migrations/` criam tabelas, RLS, triggers, os buckets
`renders`/`videos`, as funções de crédito e a orquestração atômica do tour.

```bash
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push
```

> O host direto `db.<ref>.supabase.co` foi descontinuado; o CLI usa o pooler
> automaticamente após o `link`. Para aplicar sem login:
> `npx supabase db push --db-url "postgresql://postgres.<ref>:<senha>@aws-1-<region>.pooler.supabase.com:5432/postgres"`

## 3. Edge Functions

Defina os **secrets** (nunca vão para o frontend nem para o git):

```bash
npx supabase secrets set \
  FAL_KEY=<sua_chave_fal> \
  FAL_MODEL=fal-ai/bytedance/seedance/v1.5/pro/image-to-video \
  WEBHOOK_SECRET=<string_aleatória_e_secreta>
```

`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são injetados automaticamente — não setar.

Deploy:

```bash
npx supabase functions deploy generate-video fal-webhook
```

- `generate-video` (exige JWT): valida o usuário, debita crédito atômico, cria o
  job e submete a geração ao fal com webhook.
- `fal-webhook` (`verify_jwt = false`, protegida por `?secret=`): recebe o
  callback do fal, baixa o MP4, sobe ao bucket `videos`, atualiza o job e, no
  tour, orquestra os segmentos + o merge. Em falha, marca `failed` e **devolve o
  crédito**.

## 4. Auth

Projeto novo vem com **"Confirm email" ligado**. Para testar sem caixa de e-mail,
desligue em *Authentication → Providers → Email → Confirm email* (ou confirme
pelo link enviado).

## Créditos

Novo usuário começa com **5 créditos**. Single custa **1**; tour custa
**(nº de fotos − 1)**. Débito no `generate-video`, devolução no `fal-webhook` em
caso de falha. Sem pagamentos no MVP (helper `add_credits` existe, sem UI).

## Segurança

- RLS ativo em todas as tabelas; buckets privados + signed URLs com expiração.
- `FAL_KEY` e a service role key vivem **só** nas Edge Functions.
- `fal-webhook` validada por `WEBHOOK_SECRET`.
- Upload restrito a JPEG/PNG, ≤ 10 MB, máx. 5 fotos por job.

## Estrutura

```
src/
  components/   StatusBadge, Loading
  lib/          supabase, auth, useProfile, types
  pages/        Login, Dashboard, NewVideo, JobView
supabase/
  migrations/   schema, créditos, policies, tour, realtime
  functions/    generate-video, fal-webhook, _shared (prompts, cors)
```

## Scripts

```bash
npm run dev      # dev server
npm run build    # type-check + build de produção
npm run lint     # oxlint
```
