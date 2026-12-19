import { useState } from "react";
import { Send } from "lucide-react";
import { answer, ASK_EXAMPLES } from "@/lib/pos/ask";
import { usePos } from "@/lib/pos/store";

type Turn = { question: string; reply: string };

export function AskPanel() {
  const sales = usePos((state) => state.sales);
  const products = usePos((state) => state.products);
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);

  function ask(question: string) {
    const clean = question.trim();
    if (!clean) return;
    setTurns((current) =>
      [{ question: clean, reply: answer(clean, sales, products, Date.now()) }, ...current].slice(
        0,
        20,
      ),
    );
    setText("");
  }

  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          ask(text);
        }}
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value.slice(0, 200))}
          placeholder="למשל: כמה מכרתי היום לעומת שישי שעבר?"
          aria-label="שאלה על המכירות"
          className="h-12 min-w-0 flex-1 rounded-xl bg-surface px-3 ring-1 ring-line"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          aria-label="שאילה"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-pine text-pine-ink disabled:opacity-40"
        >
          <Send className="size-5 -scale-x-100" />
        </button>
      </form>
      <div className="flex flex-wrap gap-2">
        {ASK_EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => ask(example)}
            className="min-h-11 rounded-full bg-surface px-3 text-sm ring-1 ring-line"
          >
            {example}
          </button>
        ))}
      </div>
      <ul className="space-y-2">
        {turns.map((turn, index) => (
          <li key={index} className="rounded-2xl bg-surface p-4 ring-1 ring-line">
            <p className="text-sm text-muted">{turn.question}</p>
            <p className="mt-1 whitespace-pre-line">{turn.reply}</p>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">
        התשובות מחושבות מהמכירות בקופה הזאת, בלי לשלוח נתונים החוצה.
      </p>
    </div>
  );
}
