import type { ClientManifest, PaneView } from "@pane-ade/sdk/client";
import {
  Button,
  Checkbox,
  Icon,
  Input,
  List,
  ListItem,
  paneClient,
  reportError,
  workbench,
} from "@pane-ade/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { manifest, type Todo } from "../shared/index.ts";
import type { methods } from "../shared/methods.ts";

const PANE = "todo";

// Calls are typed by the schemas the pane declares in `shared/methods.ts` (a type-only import).
const api = paneClient<typeof methods>(PANE);

// The server pushes `todo.changed` after every write; each open pane refetches.
const changeListeners = new Set<() => void>();

const anyPayload = { safeParse: (data: unknown) => ({ success: true as const, data }) };

const fail = (cause: unknown): void => {
  reportError(cause, { source: "todo" });
};

/** The list, kept current by the push, plus the writes. */
function useTodos() {
  const [todos, setTodos] = useState<readonly Todo[] | undefined>(undefined);
  // Only the latest fetch may write, and none after unmount.
  const latest = useRef(0);

  const refresh = useCallback(() => {
    latest.current += 1;
    const mine = latest.current;
    api.call("list").then((next) => {
      if (latest.current === mine) setTodos(next);
    }, fail);
  }, []);

  useEffect(() => {
    refresh();
    changeListeners.add(refresh);
    return () => {
      latest.current = -1;
      changeListeners.delete(refresh);
    };
  }, [refresh]);

  return {
    todos,
    create: (title: string) => api.call("create", { title }).then(refresh, fail),
    update: (id: string, change: { title?: string; done?: boolean }) =>
      api.call("update", { id, ...change }).then(refresh, fail),
    move: (id: string, beforeId: string | null) =>
      api.call("move", { id, beforeId }).then(refresh, fail),
    remove: (id: string) => api.call("remove", { id }).then(refresh, fail),
  };
}

interface EditTitleProps {
  title: string;
  onSave: (title: string) => void;
  onCancel: () => void;
}

function EditTitle({ title, onSave, onCancel }: EditTitleProps) {
  const [draft, setDraft] = useState(title);
  return (
    <Input
      aria-label={`Edit: ${title}`}
      value={draft}
      autoFocus
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => (draft.trim() === "" ? onCancel() : onSave(draft))}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") onCancel();
      }}
    />
  );
}

interface RowProps {
  todo: Todo;
  onToggle: (done: boolean) => void;
  onRename: (title: string) => void;
  onRemove: () => void;
  /** Move one place up (-1) or down (1) in the group: the keyboard way to reorder. */
  onShift: (by: -1 | 1) => void;
  drag: RowDrag;
}

/** What a row needs to take part in a drag: whether it is dragged or hovered, and the events. */
interface RowDrag {
  dragging: boolean;
  hovered: boolean;
  onStart: () => void;
  onEnd: () => void;
  onOver: () => void;
  onDrop: () => void;
}

function Row({ todo, onToggle, onRename, onRemove, onShift, drag }: RowProps) {
  const [editing, setEditing] = useState(false);
  const done = todo.completedAt !== null;
  return (
    <ListItem
      data-done={done}
      data-dragging={drag.dragging || undefined}
      data-drop={drag.hovered ? "before" : undefined}
      draggable={!editing}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", todo.id);
        drag.onStart();
      }}
      onDragEnd={drag.onEnd}
      onDragOver={(event) => {
        event.preventDefault();
        drag.onOver();
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        drag.onDrop();
      }}
    >
      <Checkbox checked={done} onCheckedChange={onToggle} aria-label={`Done: ${todo.title}`} />
      {editing ? (
        <EditTitle
          title={todo.title}
          onCancel={() => setEditing(false)}
          onSave={(title) => {
            setEditing(false);
            if (title.trim() !== todo.title) onRename(title);
          }}
        />
      ) : (
        <button
          type="button"
          data-pane-ade-slot="todo-title"
          title="Alt+Up or Alt+Down moves it"
          onClick={() => setEditing(true)}
          onKeyDown={(event) => {
            if (!event.altKey) return;
            if (event.key === "ArrowUp") onShift(-1);
            else if (event.key === "ArrowDown") onShift(1);
            else return;
            event.preventDefault();
          }}
        >
          {todo.title}
        </button>
      )}
      {todo.completedAt === null ? null : (
        <time data-pane-ade-slot="todo-date" dateTime={todo.completedAt}>
          {new Date(todo.completedAt).toLocaleDateString()}
        </time>
      )}
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={`Delete: ${todo.title}`}
        onClick={onRemove}
      >
        <Icon name="x" />
      </Button>
    </ListItem>
  );
}

interface AddFormProps {
  onAdd: (title: string) => Promise<void>;
}

function AddForm({ onAdd }: AddFormProps) {
  const [title, setTitle] = useState("");
  return (
    <form
      data-pane-ade-slot="todo-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (title.trim() === "") return;
        void onAdd(title).then(() => setTitle(""));
      }}
    >
      <Input
        aria-label="New todo"
        value={title}
        placeholder="What needs doing?"
        onChange={(event) => setTitle(event.target.value)}
      />
      <Button type="submit" variant="primary">
        Add
      </Button>
    </form>
  );
}

type TodoActions = Pick<ReturnType<typeof useTodos>, "update" | "remove" | "move">;

interface GroupProps {
  title: string;
  todos: readonly Todo[];
  actions: TodoActions;
}

function Group({ title, todos, actions }: GroupProps) {
  // Each group tracks its own drag, so a todo dragged from the other group is ignored here.
  const [dragId, setDragId] = useState<string | null>(null);
  // The row a drop would land before; null is the end of the group.
  const [overId, setOverId] = useState<string | null | undefined>(undefined);
  const end = () => {
    setDragId(null);
    setOverId(undefined);
  };
  const dropBefore = (beforeId: string | null) => {
    if (dragId !== null && dragId !== beforeId) void actions.move(dragId, beforeId);
    end();
  };
  return (
    <section data-pane-ade-slot="todo-group">
      <h3 data-pane-ade-slot="todo-group-title">
        {title} ({todos.length})
      </h3>
      <List
        data-drop={dragId !== null && overId === null ? "end" : undefined}
        onDragOver={(event) => {
          if (dragId === null) return;
          event.preventDefault();
          setOverId(null);
        }}
        onDrop={(event) => {
          event.preventDefault();
          dropBefore(null);
        }}
      >
        {todos.map((todo, index) => (
          <Row
            key={todo.id}
            todo={todo}
            onShift={(by) => {
              // Up lands before the previous row; down lands before the row after the next.
              if (by < 0 && index > 0) void actions.move(todo.id, todos[index - 1]?.id ?? null);
              if (by > 0 && index < todos.length - 1) {
                void actions.move(todo.id, todos[index + 2]?.id ?? null);
              }
            }}
            onToggle={(done) => void actions.update(todo.id, { done })}
            onRename={(name) => void actions.update(todo.id, { title: name })}
            onRemove={() => void actions.remove(todo.id)}
            drag={{
              dragging: dragId === todo.id,
              hovered: dragId !== null && overId === todo.id,
              onStart: () => setDragId(todo.id),
              onEnd: end,
              onOver: () => {
                if (dragId !== null) setOverId(todo.id);
              },
              onDrop: () => dropBefore(todo.id),
            }}
          />
        ))}
      </List>
    </section>
  );
}

function TodoList() {
  const { todos, create, update, remove, move } = useTodos();
  if (todos === undefined) return <p data-pane-ade-slot="todo-loading">…</p>;
  const actions = { update, remove, move };
  return (
    <div data-pane-ade-slot="todo">
      <AddForm onAdd={create} />
      {todos.length === 0 ? (
        <p data-pane-ade-slot="todo-empty">Nothing to do.</p>
      ) : (
        <div data-pane-ade-slot="todo-groups">
          <Group
            title="To do"
            todos={todos.filter((todo) => todo.completedAt === null)}
            actions={actions}
          />
          <Group
            title="Done"
            todos={todos.filter((todo) => todo.completedAt !== null)}
            actions={actions}
          />
        </div>
      )}
    </div>
  );
}

const view: PaneView = { icon: "list-checks", title: () => "todo", View: TodoList };

const target = { kind: "pane", type: "todo" } as const;

// The pane is a singleton (see the shared manifest), so opening it again reveals it.
const newTodo = () => void workbench.open({ target });

// The shell search turns into a text box; an empty answer (null value) adds nothing. The
// server's `todo.changed` push refreshes every open pane.
async function addTodo(): Promise<void> {
  const chosen = await workbench.pick({
    kind: "name",
    options: { default: "", placeholder: "What needs doing?" },
  });
  const title = typeof chosen?.value === "string" ? chosen.value.trim() : "";
  if (title === "") return;
  await api.call("create", { title }).catch(fail);
}

const client: ClientManifest = {
  ...manifest,
  views: { todo: view },
  commandHandlers: {
    "pane.newTodo": newTodo,
    "todo.add": () => void addTodo(),
  },
  activate(ctx) {
    ctx.onPush("todo.changed", anyPayload, () => {
      for (const listener of changeListeners) listener();
    });
  },
};

export default client;
