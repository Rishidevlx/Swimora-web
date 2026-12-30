import type { FC } from 'react';
import { MessageCircle } from 'lucide-react';
import { buildWhatsAppLink } from '../data/swimoraConfig';

/**
 * Renders only when the official WhatsApp number is verified.
 * Sticky header already exposes `Enquire now`, avoiding duplicate floating clutter.
 */
export const FloatingWhatsApp: FC = () => {
  const whatsappUrl = buildWhatsAppLink();
  if (!whatsappUrl) return null;

  return (
    <a
      href={whatsappUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="floating-whatsapp-btn"
      aria-label="Enquire on WhatsApp (opens in new tab)"
    >
      <MessageCircle size={18} aria-hidden="true" />
      <span>WhatsApp</span>
    </a>
  );
};
