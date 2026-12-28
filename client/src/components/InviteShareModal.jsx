import { buildInviteShareMessage, copyToClipboard, triggerQuickShare } from '../utils/share.js';
import { CheckIcon, CopyIcon, ShareIcon } from './Icons.jsx';
import { ModalSheet } from './ModalSheet.jsx';

export function InviteShareModal({ invite, onClose, notify }) {
  if (!invite) return null;

  const { name, url, tripName, note, copied } = invite;
  const shareText = `${buildInviteShareMessage({ name, tripName })}\n${url}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(
    buildInviteShareMessage({ name, tripName })
  )}`;

  async function handleCopy() {
    const ok = await copyToClipboard(url);
    notify(ok ? 'Invite link copied to clipboard' : 'Could not auto-copy — select and copy manually', !ok);
  }

  async function handleQuickShare() {
    const result = await triggerQuickShare({ name, url, tripName });
    if (result === 'unavailable') {
      await handleCopy();
      notify('Share sheet unavailable on this browser — link copied instead');
    }
  }

  return (
    <ModalSheet
      title={`Invite Link — ${name}`}
      onClose={onClose}
      id="invite-share-modal"
    >
      <div className="invite-link-box">
        {copied && (
          <div className="invite-copied-pill" id="invite-copied-pill">
            <CheckIcon size={14} /> Link automatically copied to clipboard
          </div>
        )}
        <span style={{ fontSize: '0.88rem', color: 'var(--ink)' }}>
          {note || 'Share this one-time invitation link (valid for 7 days) so they can set their password:'}
        </span>
        <div className="invite-link-url" id="generated-invite-url">
          {url}
        </div>
        <div className="invite-share-actions">
          <button
            id="invite-quick-share-btn"
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleQuickShare}
          >
            <ShareIcon size={15} /> Share via Phone Apps
          </button>
          <button
            id="invite-copy-link-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleCopy}
          >
            <CopyIcon size={15} /> Copy Link
          </button>
        </div>
        <div className="invite-social-row">
          <a
            id="invite-whatsapp-link"
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-pool btn-sm"
          >
            WhatsApp
          </a>
          <a
            id="invite-telegram-link"
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-secondary btn-sm"
          >
            Telegram
          </a>
        </div>
      </div>
    </ModalSheet>
  );
}
