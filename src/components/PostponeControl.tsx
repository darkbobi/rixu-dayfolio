import { useState } from 'react';

export function PostponeControl({ onPostpone }: { onPostpone: (days: number) => void }) {
  const [value, setValue] = useState('1');
  const days = Number(value);
  const valid = /^\d+$/.test(value) && Number.isSafeInteger(days) && days > 0;

  return (
    <div className="postpone-control">
      <label>
        从今天起
        <input aria-label="顺延天数" inputMode="numeric" value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (valid) onPostpone(days);
            }
          }} />
        天后
      </label>
      <button type="button" className="outline" disabled={!valid} onClick={() => onPostpone(days)}>顺延</button>
    </div>
  );
}
