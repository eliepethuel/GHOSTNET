import { Bug, Camera, CirclePlus, File as FileIcon, Image as ImageIcon, Paperclip, Send, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

import { toBlob } from '../lib/bytes';
import { aliasColor, hhmm, humanSize, withAlpha } from '../lib/format';
import { pickFile, readPickedFile, saveBytes, scrubImage } from '../lib/media';
import type { ChatMessage } from '../lib/models';
import { GameService, game, useGame } from '../lib/service';
import { NEON } from '../lib/theme';
import { AliasAvatar, AppBar, Spinner } from '../ui/common';
import { Sheet, SheetItem, useOverlay } from '../ui/overlay';
import { useGuard } from '../ui/toast';
import { useTargetSheet } from './TargetSheet';

/** Écran plein pour un message privé. */
export function DmScreen() {
  const { playerId = '' } = useParams();
  const s = useGame();
  const openSheet = useTargetSheet();
  const other = s.player(playerId);
  const me = s.playerId;

  if (!me || !other) {
    return (
      <div className="screen">
        <AppBar title="> MESSAGE PRIVÉ" back="/home?tab=cibles" />
        <div className="empty">{s.players.length ? '> alias introuvable' : <Spinner />}</div>
      </div>
    );
  }

  const channel = GameService.dmChannel(me, other.id);
  return (
    <div className="screen">
      <AppBar
        back="/home?tab=cibles"
        title={
          <>
            <AliasAvatar alias={other.alias} exposed={other.exposed} size={28} />
            <span>{other.alias}</span>
          </>
        }
        actions={
          <button className="icon-btn" title="Outils et accusation" aria-label="Outils et accusation" onClick={() => openSheet(other)}>
            <Bug size={22} />
          </button>
        }
      />
      <ChatView key={channel} channel={channel} trackOpen />
    </div>
  );
}

type Attachment = { kind: 'photo' | 'file'; keepName: boolean; file: Promise<File | null> };

export function ChatView({ channel, trackOpen = false }: { channel: string; trackOpen?: boolean }) {
  const s = useGame();
  const guard = useGuard();
  const overlay = useOverlay();
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (trackOpen) {
      game.openChannels.add(channel);
      game.markRead(channel);
    }
    let alive = true;
    game
      .loadChannel(channel)
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
      if (trackOpen) game.openChannels.delete(channel);
    };
  }, [channel, trackOpen]);

  const afterSend = () => {
    // Sans temps réel, le message envoyé ne reviendrait pas tout seul.
    if (!game.connected) game.loadChannel(channel).catch(() => {});
  };

  const sendText = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setSending(true);
    const ok = await guard(async () => {
      await s.sendText(channel, text);
      return true;
    });
    if (ok) {
      setInput('');
      afterSend();
    }
    setSending(false);
  };

  const attach = async () => {
    // Le sélecteur de fichiers doit s'ouvrir dans le clic lui-même, d'où pickFile() dans onClick.
    const picked = await overlay.open<Attachment>('sheet', (close) => (
      <Sheet>
        <SheetItem
          icon={<ImageIcon size={22} color={NEON.green} />}
          title="Photo de la galerie"
          onClick={() => close({ kind: 'photo', keepName: false, file: pickFile({ accept: 'image/*' }) })}
        />
        <SheetItem
          icon={<Camera size={22} color={NEON.green} />}
          title="Prendre une photo"
          onClick={() =>
            close({ kind: 'photo', keepName: false, file: pickFile({ accept: 'image/*', capture: 'environment' }) })
          }
        />
        <SheetItem
          icon={<Paperclip size={22} color={NEON.green} />}
          title="Fichier (nom masqué)"
          onClick={() => close({ kind: 'file', keepName: false, file: pickFile() })}
        />
        <SheetItem
          icon={<Paperclip size={22} color={NEON.amber} />}
          title="Fichier (garder le nom)"
          subtitle="Un nom de fichier peut te trahir"
          onClick={() => close({ kind: 'file', keepName: true, file: pickFile() })}
        />
      </Sheet>
    ));
    if (!picked) return;
    const file = await picked.file;
    if (!file) return;
    setSending(true);
    const ok = await guard(async () => {
      if (picked.kind === 'photo') {
        await s.sendFile(channel, await scrubImage(file), { image: true });
      } else {
        const f = await readPickedFile(file, picked.keepName);
        await s.sendFile(channel, f.bytes, { image: false, name: f.name });
      }
      return true;
    });
    if (ok) afterSend();
    setSending(false);
  };

  const msgs = s.channels.get(channel) ?? [];

  return (
    <>
      {loading && msgs.length === 0 ? (
        <div className="empty">
          <Spinner size={28} />
        </div>
      ) : msgs.length === 0 ? (
        <div className="empty">&gt; canal vide. Lance la conversation.</div>
      ) : (
        <div className="messages">
          {[...msgs].reverse().map((m) => (
            <Bubble key={m.id} msg={m} />
          ))}
        </div>
      )}
      <div className="composer">
        <button className="icon-btn" onClick={() => void attach()} disabled={sending} aria-label="Joindre une photo ou un fichier">
          <CirclePlus size={24} />
        </button>
        <textarea
          className="input"
          rows={Math.min(4, Math.max(1, input.split('\n').length))}
          placeholder="message chiffré..."
          enterKeyHint="send"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void sendText();
            }
          }}
        />
        <button className="icon-btn filled" onClick={() => void sendText()} disabled={sending} aria-label="Envoyer">
          {sending ? <Spinner /> : <Send size={20} />}
        </button>
      </div>
    </>
  );
}

function Bubble({ msg }: { msg: ChatMessage }) {
  const s = useGame();
  const openSheet = useTargetSheet();
  const mine = msg.senderId === s.playerId;
  const sender = s.player(msg.senderId);
  const alias = sender?.alias ?? '???';
  const color = sender?.exposed ? NEON.red : aliasColor(alias);
  return (
    <div className={`bubble ${mine ? 'mine' : ''}`} style={mine ? undefined : { borderColor: withAlpha(color, 0.4) }}>
      {!mine && (
        <button
          className="bubble-sender"
          style={{ color }}
          disabled={!sender || sender.id === s.playerId}
          onClick={() => sender && openSheet(sender)}
        >
          {sender?.realName ? `${alias} (${sender.realName})` : alias}
        </button>
      )}
      <BubbleContent msg={msg} />
      <div className="bubble-time">{hhmm(msg.at)}</div>
    </div>
  );
}

function BubbleContent({ msg }: { msg: ChatMessage }) {
  const guard = useGuard();
  switch (msg.type) {
    case 'image':
      return msg.fileId && msg.fileKey ? (
        <EncryptedImage fileId={msg.fileId} fileKey={msg.fileKey} />
      ) : (
        <span className="red">[image illisible]</span>
      );
    case 'file':
      return (
        <button
          className="file-chip"
          onClick={() =>
            void guard(async () => {
              if (!msg.fileId || !msg.fileKey) throw new Error('Fichier incomplet');
              saveBytes(await game.fetchFile(msg.fileId, msg.fileKey), msg.fileName ?? 'fichier');
            })
          }
        >
          <FileIcon size={22} color={NEON.cyan} />
          <span className="col">
            <span className="cyan">{msg.fileName ?? 'fichier'}</span>
            <span className="muted tiny">{humanSize(msg.size)} · cliquer pour télécharger</span>
          </span>
        </button>
      );
    case 'error':
      return <div className="bubble-error">{msg.text}</div>;
    default:
      return <div className="bubble-text">{msg.text ?? ''}</div>;
  }
}

function EncryptedImage({ fileId, fileKey }: { fileId: string; fileKey: string }) {
  const overlay = useOverlay();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    game
      .fetchFile(fileId, fileKey)
      .then((bytes) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(toBlob(bytes, 'image/jpeg'));
        setUrl(objectUrl);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [fileId, fileKey]);

  if (failed) return <span className="red">[image illisible]</span>;
  if (!url) return <div className="img-placeholder">&gt; déchiffrement...</div>;

  const openViewer = () =>
    void overlay.open<void>('full', (close) => (
      <div className="full">
        <div className="appbar" style={{ background: '#000' }}>
          <button className="icon-btn" onClick={() => close()} aria-label="Fermer">
            <X size={24} />
          </button>
        </div>
        <div className="full-body" onClick={() => close()}>
          <img src={url} alt="Image déchiffrée" />
        </div>
      </div>
    ));

  return <img className="bubble-img" src={url} alt="Image chiffrée de bout en bout" onClick={openViewer} />;
}
