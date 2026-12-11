interface CloseButtonProps {
  /** What closing does, for its accessible name and title. */
  readonly label: string;
  readonly onClose: () => void;
}

/** The way out of something laid over the page: a red cross for its top right corner. */
export function CloseButton({ label, onClose }: CloseButtonProps) {
  return (
    <button
      type="button"
      className="close-button"
      aria-label={label}
      title={label}
      onClick={onClose}
    >
      <svg viewBox="0 0 10 10" aria-hidden="true">
        <path d="M2 2l6 6M8 2l-6 6" />
      </svg>
    </button>
  );
}
