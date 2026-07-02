# BUILD.md — Plataforma de Renders → Vídeo (MVP)

> Documento de especificação para o **Claude Code**. Salve este arquivo na raiz do projeto.
> Construa de forma **incremental**, seguindo as fases no fim do documento. Não pule fases.
> Pare e peça confirmação ao final de cada fase antes de seguir para a próxima.

---

## 1. O que estamos construindo

Uma plataforma web onde um **arquiteto faz upload de 1 a 5 fotos de um ambiente** e recebe de volta um **vídeo curto com movimento de câmera cinematográfico** gerado por IA, preservando a fidelidade das imagens.

Existem **dois modos**:
- **Single (1 foto):** vídeo de ~8s com um movimento de câmera simples (dolly, travelling ou drone).
- **Tour (2 a 5 fotos):** as fotos cobrem o ambiente de ângulos diferentes e o sistema gera um **percurso contínuo que "dá a volta" pelo ambiente** (efeito 360 de tour), encadeando as fotos e juntando num vídeo só.

**Escopo do MVP:**
- Cadastro / login.
- Upload de 1 a 5 fotos por job, **com ordenação** (a ordem define o caminho do tour).
- Escolha de preset de movimento (modo single) ou geração de tour (modo multi-foto).
- Geração assíncrona.
- Preview + download do MP4.
- Sistema simples de **créditos**.

**Fora do MVP:** plantas, modelos 3D, edição de trajetória, branding/marca d'água, trilha sonora, pagamentos. Deixe ganchos, não implemente.

> Nota sobre "360": isto gera um **tour cinematográfico que percorre o ambiente**, não um vídeo 360° equiretangular (VR). Renders comuns não costuram um 360° esférico real; o tour encadeado é o que entrega a sensação de "dar a volta" com as imagens que o arquiteto tem.

---

## 2. Stack

- **Frontend:** React + Vite + TypeScript. Roteamento com `react-router-dom`. Estilo com Tailwind CSS.
- **Backend / infra:** Supabase (Auth, Postgres, Storage, Edge Functions, Realtime).
- **Geração de vídeo:** API do **fal.ai** (agregador — dá o modelo mais barato, o já validado e o merge de vídeo por uma API só).
- **Cliente de vídeo:** pacote `@fal-ai/client`, usado **somente nas Edge Functions** (nunca no frontend).

---

## 3. Provedor de vídeo: modelos (configuráveis por env)

Nunca hardcode IDs de modelo. Use variáveis de ambiente.

- **Geração (modelo padrão, mais barato com boa fidelidade):** Seedance 1.5 Pro
  `fal-ai/bytedance/seedance/v1.5/pro/image-to-video`
  Suporta `image_url` (start frame) **e** `end_image_url` (end frame) — essencial para o modo tour.
  Custo aproximado: ~US$0,05–0,09 por segmento de 4–5s a 480p sem áudio.
- **Modelo já validado (alternativa):** Hailuo (MiniMax). Confirme o ID exato em https://fal.ai/models e ponha no `.env`. Não invente o ID.
- **Junção dos segmentos (modo tour):** `fal-ai/ffmpeg-api/merge-videos` — junta 2+ vídeos numa única saída.

Parâmetros de geração (defaults; configuráveis):
- `resolution: "480p"` na triagem.
- `duration`: `8` no modo single; `4` ou `5` por segmento no modo tour (mais curto, pois é transição entre 2 frames).
- `aspect_ratio: "auto"`, `generate_audio: false`, `camera_fixed: false`.

> Alternativa de engenharia mais simples (porém mais cara): o endpoint **Seedance 2.0 Reference-to-Video** aceita várias imagens (até 9) numa única chamada, dispensando a orquestração de merge. Se a orquestração multi-segmento abaixo ficar complexa demais para o MVP, considere trocar o modo tour por esse endpoint. Decida com base em custo vs. simplicidade e confirme o ID na doc.

---

## 4. Arquitetura (assíncrona — obrigatório)

A geração leva de 30s a ~2min por segmento, então **nunca** bloqueie a request HTTP.

### Modo single (1 foto)
```
Frontend → upload foto → Edge "generate-video"
  → cria job (status processing) → fal.queue.submit (1 geração, webhookUrl → fal-webhook)
fal pronto → Edge "fal-webhook" → baixa MP4 → sobe ao Storage → job completed
Frontend (Realtime) → mostra o vídeo
```

### Modo tour (2 a 5 fotos)
```
Frontend → upload das N fotos (ordenadas) → Edge "generate-video"
  → cria job pai (mode=tour, status processing)
  → cria N-1 SEGMENTOS (foto[i] como start, foto[i+1] como end)
  → submete cada segmento ao fal (webhookUrl → fal-webhook, com segment_id)
fal pronto (cada segmento) → Edge "fal-webhook"
  → marca o segmento como completed (+ url)
  → SE todos os segmentos do job terminaram:
        → submete fal-ai/ffmpeg-api/merge-videos com as URLs na ordem (webhook → fal-webhook, tipo=merge)
merge pronto → Edge "fal-webhook" (tipo=merge)
  → baixa o MP4 final → sobe ao Storage → job pai completed
Frontend (Realtime) → mostra o vídeo do tour
```

**Cuidado com condição de corrida:** dois segmentos podem terminar quase juntos e ambos acharem que são "o último". Faça a checagem "todos terminaram?" de forma **atômica** no banco (ex.: uma função SQL que conta segmentos pendentes dentro de uma transação, ou um contador decrementado atomicamente). Só dispare o merge uma vez.

Em qualquer erro (geração ou merge): marcar job `failed`, gravar o erro e **devolver os créditos**.

---

## 5. Schema do banco (Postgres / Supabase)

RLS ativo em todas as tabelas.

```sql
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  credits integer not null default 5,           -- 5 créditos grátis (permite testar um tour)
  created_at timestamptz not null default now()
);

create table public.video_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null default 'single',           -- 'single' | 'tour'
  source_image_urls text[] not null,             -- 1 a 5 caminhos no bucket "renders", em ordem
  prompt text not null,
  movement_type text,                            -- usado no modo single
  model text not null,
  status text not null default 'queued',         -- queued|processing|merging|completed|failed
  output_video_url text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Segmentos do modo tour (1 linha por par de fotos consecutivas)
create table public.job_segments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.video_jobs(id) on delete cascade,
  seq integer not null,                          -- ordem do segmento (0,1,2,...)
  start_image_url text not null,
  end_image_url text not null,
  fal_request_id text,
  status text not null default 'queued',         -- queued|processing|completed|failed
  output_video_url text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.video_jobs enable row level security;
alter table public.job_segments enable row level security;

create policy "own profile" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "own jobs read" on public.video_jobs
  for select using (auth.uid() = user_id);
create policy "own jobs insert" on public.video_jobs
  for insert with check (auth.uid() = user_id);
create policy "own segments read" on public.job_segments
  for select using (
    exists (select 1 from public.video_jobs j
            where j.id = job_segments.job_id and j.user_id = auth.uid())
  );

create function public.handle_new_user() returns trigger
language plpgsql security definer as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end; $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
```

> As Edge Functions escrevem com a **service role key** (bypassa RLS). O frontend só lê e insere o job pai.

---

## 6. Storage (Supabase)

- **`renders`** — uploads. Privado. Caminho: `{user_id}/{job_id}/{index}.{ext}`.
- **`videos`** — saídas finais e segmentos. Privado. Caminho final: `{user_id}/{job_id}.mp4`; segmentos: `{user_id}/{job_id}/seg-{seq}.mp4`.

Buckets privados + **signed URLs** com expiração para exibir/baixar e para passar ao fal.

---

## 7. Edge Functions

### `generate-video` (exige JWT)
1. Lê `mode`, `image_paths` (1 a 5, ordenados), e `movement_type` (se single).
2. Valida usuário (`supabase.auth.getUser`).
3. Calcula custo em créditos:
   - single → **1 crédito**;
   - tour → **(N-1) créditos** (1 por segmento).
4. Se `credits < custo` → 402. Senão, decrementa atomicamente.
5. Monta `prompt` (ver seção 9).
6. Gera signed URLs das fotos no bucket `renders`.
7. Insere o job pai (`video_jobs`, status `processing`).
8. **Single:** 1 `fal.queue.submit` com `image_url` + prompt, webhook → `fal-webhook?job={id}&type=single`.
   **Tour:** cria N-1 linhas em `job_segments`; para cada segmento, `fal.queue.submit` com
   `image_url = foto[i]`, `end_image_url = foto[i+1]`, `duration: 5`, webhook →
   `fal-webhook?segment={segId}&type=segment`.
9. Retorna `{ job_id }`.

```ts
import { fal } from "npm:@fal-ai/client";
fal.config({ credentials: Deno.env.get("FAL_KEY") });
// exemplo de um segmento do tour:
const { request_id } = await fal.queue.submit(Deno.env.get("FAL_MODEL"), {
  input: {
    image_url: startUrl,
    end_image_url: endUrl,
    prompt: TOUR_PROMPT,
    resolution: "480p",
    duration: "5",
    generate_audio: false,
    camera_fixed: false,
  },
  webhookUrl: `${Deno.env.get("SUPABASE_URL")}/functions/v1/fal-webhook?type=segment&segment=${segId}&secret=${Deno.env.get("WEBHOOK_SECRET")}`,
});
```

### `fal-webhook` (verify_jwt = false; protegida por `?secret=`)
> Em `supabase/config.toml`: `[functions.fal-webhook] verify_jwt = false`

Trate por `type`:
- **`type=single`** → baixa o MP4, sobe ao bucket `videos` como final, job `completed`.
- **`type=segment`** → marca o segmento `completed` (+ url). Depois, **de forma atômica**, verifica se ainda há segmentos pendentes do mesmo job:
  - se ainda há → não faz mais nada;
  - se foi o último → muda job para `merging` e submete `fal-ai/ffmpeg-api/merge-videos` com as URLs dos segmentos **ordenadas por `seq`**, webhook → `fal-webhook?type=merge&job={id}`.
- **`type=merge`** → baixa o MP4 final, sobe ao bucket `videos`, job `completed`.
- Em erro de qualquer etapa → job `failed`, grava erro, **devolve os créditos** cobrados.

```ts
// merge dos segmentos (quando o último terminar):
await fal.queue.submit("fal-ai/ffmpeg-api/merge-videos", {
  input: { video_urls: orderedSegmentUrls },   // confirmar o nome do campo na doc do endpoint
  webhookUrl: `${SUPABASE_URL}/functions/v1/fal-webhook?type=merge&job=${jobId}&secret=${WEBHOOK_SECRET}`,
});
```
> Confirme na doc do `merge-videos` o nome exato do campo de entrada (lista de URLs) antes de assumir.

---

## 8. Variáveis de ambiente

**Edge Functions (secrets do Supabase):**
```
FAL_KEY=...
FAL_MODEL=fal-ai/bytedance/seedance/v1.5/pro/image-to-video
WEBHOOK_SECRET=...
SUPABASE_URL=...                  # injetado
SUPABASE_SERVICE_ROLE_KEY=...     # injetado
```

**Frontend (`.env`, prefixo VITE_):**
```
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```
> A chave do fal **JAMAIS** vai ao frontend.

---

## 9. Presets de movimento (módulo `prompts.ts`)

```ts
// Modo single — movimento sobre uma foto:
export const MOVEMENT_PROMPTS: Record<string, string> = {
  dolly:
    "Slow cinematic dolly push-in, camera moves straight forward with gentle parallax. Smooth steady slow speed. " +
    "Rigid static architecture, walls, paneling, shelves and furniture do not deform, straight lines stay perfectly straight, no warping. Photorealistic, warm lighting. No people, no morphing, no flicker.",
  travelling:
    "Slow lateral tracking shot, camera glides smoothly sideways with natural parallax. Steady cinematic speed. " +
    "Rigid static interior, straight lines stay straight, furniture does not deform. Photorealistic. No people, no morphing, no warping.",
  drone:
    "Slow cinematic aerial drone shot, camera floats near the ceiling and slowly descends while gliding forward, revealing the depth of the space. Very slow, steady, fluid motion. " +
    "Rigid static architecture, fixed geometry, straight lines stay straight, no warping. Photorealistic, stable. No people.",
};

// Modo tour — transição suave de um ângulo do ambiente ao próximo (start→end frame):
export const TOUR_PROMPT =
  "Smooth cinematic camera move continuously walking through the room, gliding from the first viewpoint to the next with natural parallax, as if touring the space. Very slow, steady, fluid motion at constant speed. " +
  "Rigid static architecture, fixed geometry, walls, wood paneling, shelves and furniture do not move or deform, all straight lines stay perfectly straight, no warping, no bending. Photorealistic, warm interior lighting, stable smooth motion. No people, no morphing, no flicker.";
```

---

## 10. Frontend (React)

Páginas:
- **/login** — Supabase Auth.
- **/** (dashboard) — créditos restantes; botão "Novo vídeo"; lista de jobs com status e preview.
- **/new** — escolha do modo:
  - **Single:** sobe 1 foto + seletor de movimento (Dolly/Travelling/Drone).
  - **Tour:** sobe **2 a 5 fotos** com **reordenação por arrastar** (a ordem é o caminho do percurso). Mostre o custo em créditos = nº de fotos − 1.
  - Botão "Gerar" desabilitado se créditos insuficientes.
- **/job/:id** — enquanto `processing`/`merging`, loading com etapa atual; quando `completed`, player `<video>` + download.

Comportamento:
- Após submeter, **inscreva-se via Supabase Realtime** na linha do job (e opcionalmente nos segmentos) para refletir o progresso sem polling.
- No modo tour, mostre progresso útil: "Gerando trecho 2 de 4", "Juntando o vídeo...".
- Estados: `queued`, `processing`, `merging`, `completed`, `failed`.

---

## 11. Créditos

- Novo usuário começa com **5 créditos**.
- **Single = 1 crédito.** **Tour = (nº de fotos − 1) créditos** (ex.: 5 fotos = 4 créditos).
- Decrementa no `generate-video`; devolve no `fal-webhook` se falhar.
- Sem pagamentos no MVP. Função `addCredits(userId, n)` pronta, não exposta na UI.

---

## 12. Segurança (não negociável)

- RLS ativo em todas as tabelas.
- `FAL_KEY` e `SERVICE_ROLE_KEY` só nas Edge Functions.
- `fal-webhook` validado por `WEBHOOK_SECRET`.
- Buckets privados + signed URLs com expiração curta.
- Validar upload: só `image/jpeg` e `image/png`, máx. ~10MB por foto, **máx. 5 fotos** por job.

---

## 13. Plano de implementação (siga em ordem; pare ao fim de cada fase)

**Fase 0 — Setup.** Vite + React + TS + Tailwind. Supabase local (CLI). Deps. `.env.example`.

**Fase 1 — Banco e Auth.** Migration do schema (seção 5), buckets (seção 6), trigger de profile. Login funcional. Confirmar profile com 5 créditos.

**Fase 2 — Upload.** Tela `/new` com os dois modos; upload de 1 a 5 fotos com validação e reordenação no modo tour. Ainda sem gerar.

**Fase 3 — `generate-video` (single primeiro).** Implementar o fluxo single ponta a ponta (job → fal → webhook → vídeo). Validar antes de partir para o tour.

**Fase 4 — `fal-webhook` (single).** Receber callback, subir vídeo, atualizar job, devolver crédito em falha. Testar o ciclo single completo.

**Fase 5 — Modo tour.** Adicionar segmentos no `generate-video`, a orquestração no `fal-webhook` (segmentos + checagem atômica) e o passo de merge. Testar com 3 fotos antes de ir a 5.

**Fase 6 — Realtime + player.** Dashboard e `/job/:id` reagindo via Realtime (incl. progresso do tour); player + download.

**Fase 7 — Polimento.** Erros, loading, mensagens, estados vazios, responsividade básica.

---

## 14. Instruções para o Claude Code

- Trabalhe **incrementalmente**, uma fase por vez; ao terminar, resuma e **espere o OK**.
- **Faça o modo single funcionar 100% antes de iniciar o tour.** O tour reusa a mesma base.
- Confirme **IDs de modelo e nomes de parâmetros do fal** na doc oficial (https://docs.fal.ai) antes de assumir — em especial o campo de entrada do `merge-videos` e o `end_image_url`. Se algo estiver incerto, pergunte em vez de adivinhar.
- A checagem "todos os segmentos terminaram?" **precisa ser atômica** para o merge não disparar duas vezes.
- Não adicione serviços extras (Redis, filas externas, pagamentos). Supabase + fal cobrem o MVP.
- Não exponha segredos no frontend nem em commits.
- Prefira código legível e simples a abstrações prematuras.
- Escreva um `README.md` no fim com setup, variáveis e deploy das Edge Functions.
