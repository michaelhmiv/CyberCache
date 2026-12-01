import React from 'react';
import { motion } from 'framer-motion';

interface MobileCardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  rarityColor?: string;
  glow?: boolean;
}

export const MobileCard: React.FC<MobileCardProps> = ({
  children,
  className = '',
  onClick,
  rarityColor = '#FF9000',
  glow = false,
}) => {
  const sharedClassName = `bl-card relative p-2.5 ${onClick ? 'cursor-pointer active:brightness-110' : ''} ${className}`;
  const sharedStyle: React.CSSProperties = {
    borderLeftColor: rarityColor,
    borderLeftWidth: 5,
    boxShadow: glow
      ? `0 0 16px ${rarityColor}66, 5px 5px 0 rgba(0,0,0,0.75), inset 0 0 0 1px rgba(255,255,255,0.06)`
      : undefined,
  };
  const inner = <div className="relative z-10">{children}</div>;

  // MWG batch 2 (item 11; guide `card`): a clickable card is a real
  // <button> — keyboard-focusable, Enter/Space activates, announced
  // as a button — instead of a clickable div. The painted grammar is
  // the div's own (same classes, same spine/glow styles); `w-full
  // text-left` only restates the block geometry a div gets for free,
  // so the rendered card is unchanged. Non-clickable cards stay divs
  // (they routinely contain real buttons of their own).
  if (onClick) {
    return (
      <motion.button
        type="button"
        whileTap={{ scale: 0.97 }}
        onClick={onClick}
        className={`w-full text-left ${sharedClassName}`}
        style={sharedStyle}
      >
        {inner}
      </motion.button>
    );
  }

  return (
    <motion.div className={sharedClassName} style={sharedStyle}>
      {inner}
    </motion.div>
  );
};
