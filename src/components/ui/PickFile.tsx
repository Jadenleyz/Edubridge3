import { ImagePlus } from 'lucide-react';

/** A button that opens the phone's own photo or file picker. */
export function PickFile({ label, accept, disabled, onPick }: { label: string; accept: string; disabled?: boolean; onPick: (file: File) => void }) {
  return (
    <label className={`btn-plain relative cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand ${disabled ? 'opacity-60' : ''}`}>
      <ImagePlus className="h-5 w-5" aria-hidden="true" />
      {label}
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onPick(file);
        }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </label>
  );
}
