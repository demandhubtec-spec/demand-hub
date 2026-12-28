import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarClock, ExternalLink, Film, Pencil, Plus, Send, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { EmptyState } from "@/components/shared/EmptyState";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

/**
 * Agenda do Instagram: posts programados que o portal publica sozinho, sem Meta Business Suite.
 * Linhas em ig_agendamentos (só gestor). Mídias no bucket público ig-agenda (imagens viram JPG,
 * que é o formato que a API da Meta aceita). A função ig-agenda publica no horário (tick de 5 min).
 */

const FUNCAO = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ig-agenda`;
const BUCKET = "ig-agenda";
const FUSO = "-03:00"; // Brasília (sem horário de verão)

type Tipo = "IMAGE" | "CAROUSEL" | "REELS";
type Status = "rascunho" | "agendado" | "processando" | "publicado" | "erro" | "cancelado";

interface Agendamento {
  id?: string;
  titulo: string;
  tipo: Tipo;
  midias: string[];
  capa_url: string | null;
  legenda: string;
  publicar_em: string;
  status: Status;
  palavra_gatilho: string | null;
  permalink?: string | null;
  erro?: string | null;
  publicado_em?: string | null;
}

const STATUS: Record<Status, { label: string; cls: string }> = {
  rascunho: { label: "Rascunho", cls: "border-border text-muted" },
  agendado: { label: "Agendado", cls: "border-primary bg-primary-tint text-primary-bright" },
  processando: { label: "Publicando…", cls: "border-amber-400 bg-amber-50 text-amber-700" },
  publicado: { label: "Publicado", cls: "border-emerald-400 bg-emerald-50 text-emerald-700" },
  erro: { label: "Erro", cls: "border-red-400 bg-red-50 text-red-700" },
  cancelado: { label: "Cancelado", cls: "border-border text-muted line-through" },
};

const TIPOS: { tipo: Tipo; label: string }[] = [
  { tipo: "CAROUSEL", label: "Carrossel" },
  { tipo: "IMAGE", label: "Imagem" },
  { tipo: "REELS", label: "Reels" },
];

const ehVideo = (u: string) => /\.(mp4|mov)(\?|$)/i.test(u);
const dataBR = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const partes = (iso: string) => {
  const d = new Date(new Date(iso).getTime() - 3 * 3600_000).toISOString();
  return { data: d.slice(0, 10), hora: d.slice(11, 16) };
};

async function chamar<T>(rota: string): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sessão expirada. Entre de novo no portal.");
  const r = await fetch(`${FUNCAO}?api=${rota}`, { headers: { authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? `Erro ${r.status}`);
  return j as T;
}

/** Converte qualquer imagem para JPG (a API da Meta só aceita JPG em post de feed). */
async function paraJpg(f: File): Promise<Blob> {
  if (f.type === "image/jpeg") return f;
  const bmp = await createImageBitmap(f);
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0);
  return await new Promise<Blob>((ok, falha) => c.toBlob((b) => (b ? ok(b) : falha(new Error("não converteu"))), "image/jpeg", 0.92));
}

async function enviarArquivo(f: File): Promise<string> {
  const video = f.type.startsWith("video/");
  const corpo = video ? f : await paraJpg(f);
  const nome = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${video ? (f.name.split(".").pop() || "mp4").toLowerCase() : "jpg"}`;
  const { error } = await supabase.storage.from(BUCKET).upload(nome, corpo, { contentType: video ? f.type || "video/mp4" : "image/jpeg", upsert: false });
  if (error) throw error;
  return supabase.storage.from(BUCKET).getPublicUrl(nome).data.publicUrl;
}

export default function AgendaInstagram() {
  const qc = useQueryClient();
  const { showToast } = useToast();
  const [editando, setEditando] = React.useState<Agendamento | null>(null);

  const lista = useQuery({
    queryKey: ["ig_agendamentos"],
    queryFn: async () => {
      const { data, error } = await supabase.from("ig_agendamentos").select("*").order("publicar_em");
      if (error) throw error;
      return (data ?? []) as Agendamento[];
    },
    refetchInterval: 60_000,
  });

  const diag = useQuery({
    queryKey: ["ig_agenda_diag"],
    queryFn: () => chamar<{ pode_publicar: boolean | null }>("diag"),
    staleTime: 10 * 60_000,
  });

  const publicarAgora = useMutation({
    mutationFn: (id: string) => chamar<{ processados: { r: string; msg?: string }[] }>(`agora&id=${id}`),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["ig_agendamentos"] });
      const p = r.processados[0];
      showToast(p?.r === "publicado" ? "Publicado no Instagram" : p?.r === "erro" ? `Erro: ${p.msg}` : "Enviado. A Meta está processando, aparece em alguns minutos.");
    },
    onError: (e) => showToast(String((e as Error).message)),
  });

  const agora = new Date();
  const proximo = { titulo: "", tipo: "CAROUSEL" as Tipo, midias: [], capa_url: null, legenda: "", publicar_em: new Date(agora.getTime() + 86400_000).toISOString(), status: "agendado" as Status, palavra_gatilho: null };
  const itens = lista.data ?? [];
  const futuros = itens.filter((a) => !["publicado", "cancelado"].includes(a.status));
  const passados = itens.filter((a) => ["publicado", "cancelado"].includes(a.status)).reverse();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-[640px]">
          <h2 className="font-display text-[20px] font-semibold">Agenda</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">
            Programe carrossel, imagem ou Reels com legenda, dia e horário. O portal publica sozinho no @demand_ia pela API oficial da
            Meta, sem precisar do Meta Business Suite. Confere a cada 5 minutos.
          </p>
        </div>
        <Button onClick={() => setEditando({ ...proximo })}>
          <Plus /> Novo post
        </Button>
      </div>

      {diag.data?.pode_publicar === false && (
        <Card className="flex gap-3 border-amber-300 bg-amber-50 p-4 text-[13px] text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <b>A Meta ainda não liberou a publicação.</b> O token do robô (META_SYSTEM_TOKEN) precisa da permissão{" "}
            <code>instagram_content_publish</code>. Gere um novo token no Business Manager (Usuários do sistema) com essa permissão e troque
            o segredo no Supabase. Os posts agendados ficam esperando e saem no próximo horário livre.
          </div>
        </Card>
      )}

      {lista.error ? (
        <EmptyState>Não consegui ler a agenda. Se a migração 0057 ainda não rodou no Supabase, rode e recarregue.</EmptyState>
      ) : lista.isLoading ? (
        <EmptyState>Carregando agenda…</EmptyState>
      ) : !futuros.length && !passados.length ? (
        <EmptyState>Nenhum post programado ainda.</EmptyState>
      ) : (
        <>
          <div className="space-y-2">
            {futuros.map((a) => (
              <Linha key={a.id} a={a} onEditar={() => setEditando(a)} onAgora={() => {
                if (window.confirm(`Publicar "${a.titulo || "este post"}" agora no Instagram?`)) publicarAgora.mutate(a.id!);
              }} />
            ))}
            {!futuros.length && <EmptyState>Nada programado daqui pra frente.</EmptyState>}
          </div>
          {!!passados.length && (
            <div className="space-y-2">
              <h3 className="pt-3 text-[13px] font-semibold uppercase tracking-wide text-muted">Já publicados</h3>
              {passados.map((a) => <Linha key={a.id} a={a} onEditar={() => setEditando(a)} />)}
            </div>
          )}
        </>
      )}

      {editando && (
        <Editor
          inicial={editando}
          onFechar={() => setEditando(null)}
          onSalvo={(msg) => {
            setEditando(null);
            qc.invalidateQueries({ queryKey: ["ig_agendamentos"] });
            showToast(msg);
          }}
        />
      )}
    </div>
  );
}

function Linha({ a, onEditar, onAgora }: { a: Agendamento; onEditar: () => void; onAgora?: () => void }) {
  const st = STATUS[a.status];
  const capa = a.tipo === "REELS" ? a.capa_url : a.midias[0];
  return (
    <Card className="flex items-center gap-4 p-3">
      <div className="h-[72px] w-[58px] shrink-0 overflow-hidden rounded-md border border-border bg-surface-2">
        {capa && !ehVideo(capa) ? <img src={capa} alt="" className="h-full w-full object-cover" loading="lazy" /> : <Film className="m-auto mt-6 h-5 w-5 text-muted" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold capitalize">{dataBR(a.publicar_em)}</span>
          <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-semibold", st.cls)}>{st.label}</span>
          <span className="text-[12px] text-muted">
            {TIPOS.find((t) => t.tipo === a.tipo)?.label}
            {a.tipo === "CAROUSEL" ? ` · ${a.midias.length} slides` : ""}
          </span>
          {a.palavra_gatilho && <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-semibold">{a.palavra_gatilho}</span>}
        </div>
        <div className="mt-1 truncate text-[14px] font-medium">{a.titulo || a.legenda.split("\n")[0]}</div>
        {a.status === "erro" && a.erro && <div className="mt-1 line-clamp-2 text-[12px] text-red-700">{a.erro}</div>}
      </div>
      <div className="flex shrink-0 gap-1">
        {a.permalink && (
          <Button variant="ghost" size="sm" asChild>
            <a href={a.permalink} target="_blank" rel="noreferrer" aria-label="Abrir no Instagram"><ExternalLink /></a>
          </Button>
        )}
        {onAgora && ["agendado", "erro", "rascunho"].includes(a.status) && (
          <Button variant="ghost" size="sm" onClick={onAgora} aria-label="Publicar agora"><Send /></Button>
        )}
        {a.status !== "processando" && <Button variant="ghost" size="sm" onClick={onEditar} aria-label="Editar"><Pencil /></Button>}
      </div>
    </Card>
  );
}

function Editor({ inicial, onFechar, onSalvo }: { inicial: Agendamento; onFechar: () => void; onSalvo: (msg: string) => void }) {
  const [a, setA] = React.useState<Agendamento>(inicial);
  const [quando, setQuando] = React.useState(partes(inicial.publicar_em));
  const [enviando, setEnviando] = React.useState(0);
  const [erro, setErro] = React.useState<string | null>(null);
  const [salvando, setSalvando] = React.useState(false);
  const set = <K extends keyof Agendamento>(k: K, v: Agendamento[K]) => setA((x) => ({ ...x, [k]: v }));
  const publicado = a.status === "publicado";

  async function adicionar(files: FileList | null, capa = false) {
    if (!files?.length) return;
    setErro(null);
    setEnviando(files.length);
    try {
      const urls: string[] = [];
      for (const f of Array.from(files)) {
        urls.push(await enviarArquivo(f));
        setEnviando((n) => n - 1);
      }
      if (capa) set("capa_url", urls[0]);
      else setA((x) => ({ ...x, midias: x.tipo === "CAROUSEL" ? [...x.midias, ...urls].slice(0, 10) : urls.slice(0, 1) }));
    } catch (e) {
      setErro(`Falhou o envio: ${(e as Error).message}`);
    } finally {
      setEnviando(0);
    }
  }

  const mover = (i: number, d: -1 | 1) =>
    setA((x) => {
      const m = [...x.midias];
      const j = i + d;
      if (j < 0 || j >= m.length) return x;
      [m[i], m[j]] = [m[j], m[i]];
      return { ...x, midias: m };
    });

  async function salvar(status: Status) {
    if (!a.midias.length) return setErro("Adicione pelo menos uma mídia.");
    if (a.tipo === "CAROUSEL" && a.midias.length < 2) return setErro("Carrossel precisa de 2 a 10 mídias.");
    if (a.tipo === "REELS" && !ehVideo(a.midias[0])) return setErro("Reels precisa de um vídeo MP4.");
    if (a.legenda.length > 2200) return setErro("A legenda passou de 2.200 caracteres.");
    const publicar_em = new Date(`${quando.data}T${quando.hora}:00${FUSO}`).toISOString();
    if (status === "agendado" && new Date(publicar_em).getTime() < Date.now() - 60_000) return setErro("Esse horário já passou. Escolha outro ou use Publicar agora na lista.");
    setErro(null);
    setSalvando(true);
    const linha = {
      titulo: a.titulo.trim(),
      tipo: a.tipo,
      midias: a.midias,
      capa_url: a.capa_url,
      legenda: a.legenda,
      publicar_em,
      status,
      palavra_gatilho: (a.palavra_gatilho ?? "").trim().toUpperCase() || null,
      erro: null,
      container_id: null,
    };
    const { error } = a.id ? await supabase.from("ig_agendamentos").update(linha).eq("id", a.id) : await supabase.from("ig_agendamentos").insert(linha);
    setSalvando(false);
    if (error) return setErro(`Não salvou: ${error.message}`);
    onSalvo(status === "rascunho" ? "Rascunho salvo" : a.id ? "Agendamento atualizado" : "Post agendado");
  }

  async function cancelar() {
    if (!a.id || !window.confirm("Cancelar este post? Ele não será publicado.")) return;
    const { error } = await supabase.from("ig_agendamentos").update({ status: "cancelado" }).eq("id", a.id);
    if (error) return setErro(error.message);
    onSalvo("Post cancelado");
  }

  async function excluir() {
    if (!a.id || !window.confirm("Excluir este agendamento da lista? (Não apaga nada do Instagram.)")) return;
    const { error } = await supabase.from("ig_agendamentos").delete().eq("id", a.id);
    if (error) return setErro(error.message);
    onSalvo("Agendamento excluído");
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-[980px] overflow-y-auto">
        <DialogTitle>{publicado ? "Post publicado" : a.id ? "Editar post" : "Novo post"}</DialogTitle>
        <DialogDescription>O portal publica no horário escolhido (horário de Brasília).</DialogDescription>

        <div className="grid gap-6 md:grid-cols-[1fr_320px]">
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo rotulo="Título (só você vê)">
                <Input value={a.titulo} maxLength={120} disabled={publicado} onChange={(e) => set("titulo", e.target.value)} placeholder="Ex.: Carrossel Plano 2027" />
              </Campo>
              <Campo rotulo="Tipo">
                <div className="flex gap-1">
                  {TIPOS.map((t) => (
                    <button
                      key={t.tipo}
                      type="button"
                      disabled={publicado}
                      onClick={() => setA((x) => ({ ...x, tipo: t.tipo, midias: t.tipo === "CAROUSEL" ? x.midias : x.midias.slice(0, 1) }))}
                      className={cn("flex-1 rounded-md border px-2 py-2 text-[13px] font-medium", a.tipo === t.tipo ? "border-primary bg-primary-tint text-primary-bright" : "border-border")}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </Campo>
              <Campo rotulo="Dia">
                <Input type="date" value={quando.data} disabled={publicado} onChange={(e) => setQuando((q) => ({ ...q, data: e.target.value }))} />
              </Campo>
              <Campo rotulo="Horário">
                <Input type="time" value={quando.hora} disabled={publicado} onChange={(e) => setQuando((q) => ({ ...q, hora: e.target.value }))} />
              </Campo>
            </div>

            <Campo rotulo={`Legenda (${a.legenda.length}/2200)`}>
              <Textarea rows={12} value={a.legenda} disabled={publicado} onChange={(e) => set("legenda", e.target.value)} />
            </Campo>

            <Campo rotulo="Palavra do gatilho (opcional, só para lembrar)">
              <Input value={a.palavra_gatilho ?? ""} disabled={publicado} onChange={(e) => set("palavra_gatilho", e.target.value.toUpperCase())} placeholder="Ex.: PLANO" />
            </Campo>
          </div>

          <div className="space-y-3">
            <Label>{a.tipo === "CAROUSEL" ? `Slides (${a.midias.length}/10, na ordem)` : a.tipo === "REELS" ? "Vídeo (MP4)" : "Imagem"}</Label>
            <div className="grid grid-cols-3 gap-2">
              {a.midias.map((u, i) => (
                <div key={u + i} className="group relative aspect-[4/5] overflow-hidden rounded-md border border-border bg-surface-2">
                  {ehVideo(u) ? <video src={u} className="h-full w-full object-cover" muted /> : <img src={u} alt={`Slide ${i + 1}`} className="h-full w-full object-cover" />}
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-[11px] font-semibold text-white">{i + 1}</span>
                  {!publicado && (
                    <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/50 p-0.5 opacity-0 transition group-hover:opacity-100">
                      <button type="button" onClick={() => mover(i, -1)} className="p-1 text-white"><ArrowLeft className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => set("midias", a.midias.filter((_, j) => j !== i))} className="p-1 text-white"><X className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={() => mover(i, 1)} className="p-1 text-white"><ArrowRight className="h-3.5 w-3.5" /></button>
                    </div>
                  )}
                </div>
              ))}
              {!publicado && (a.tipo === "CAROUSEL" ? a.midias.length < 10 : !a.midias.length) && (
                <label className="grid aspect-[4/5] cursor-pointer place-items-center rounded-md border border-dashed border-border text-center text-[12px] text-muted hover:border-primary">
                  <span><Upload className="mx-auto mb-1 h-4 w-4" />{enviando ? `Enviando ${enviando}…` : "Adicionar"}</span>
                  <input
                    type="file"
                    className="hidden"
                    multiple={a.tipo === "CAROUSEL"}
                    accept={a.tipo === "REELS" ? "video/mp4,video/quicktime" : a.tipo === "CAROUSEL" ? "image/*,video/mp4" : "image/*"}
                    onChange={(e) => adicionar(e.target.files)}
                  />
                </label>
              )}
            </div>
            {a.tipo === "REELS" && (
              <div className="space-y-2">
                <Label>Capa do Reels (opcional)</Label>
                <div className="flex items-center gap-2">
                  {a.capa_url && <img src={a.capa_url} alt="Capa" className="h-20 w-[64px] rounded-md border border-border object-cover" />}
                  {!publicado && (
                    <label className="cursor-pointer rounded-md border border-dashed border-border px-3 py-2 text-[12px] text-muted hover:border-primary">
                      {a.capa_url ? "Trocar capa" : "Enviar capa"}
                      <input type="file" className="hidden" accept="image/*" onChange={(e) => adicionar(e.target.files, true)} />
                    </label>
                  )}
                </div>
              </div>
            )}
            <p className="text-[12px] leading-relaxed text-muted">
              Imagens viram JPG automaticamente. Tamanho ideal: 1080×1350 (retrato) ou 1080×1080. Reels: MP4 vertical até 90 s.
            </p>
            {a.permalink && (
              <a href={a.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary-bright">
                Ver no Instagram <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>

        {erro && <div className="mt-4 rounded-md border border-red-300 bg-red-50 p-3 text-[13px] text-red-700">{erro}</div>}
        {a.status === "erro" && a.erro && !erro && (
          <div className="mt-4 rounded-md border border-red-300 bg-red-50 p-3 text-[13px] text-red-700">Último erro da Meta: {a.erro}</div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            {a.id && <Button variant="ghost" onClick={excluir}><Trash2 /> Excluir</Button>}
            {a.id && !publicado && a.status !== "cancelado" && <Button variant="ghost" onClick={cancelar}>Cancelar post</Button>}
          </div>
          {!publicado && (
            <div className="flex gap-2">
              <Button variant="outline" disabled={salvando || !!enviando} onClick={() => salvar("rascunho")}>Salvar rascunho</Button>
              <Button disabled={salvando || !!enviando} onClick={() => salvar("agendado")}>
                <CalendarClock /> {salvando ? "Salvando…" : "Agendar"}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{rotulo}</Label>
      {children}
    </div>
  );
}
