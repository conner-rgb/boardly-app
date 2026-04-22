import { useState, useRef, useEffect } from "react";
import { supabase } from "./supabase.js";

// ─── Palette ──────────────────────────────────────────────────────────────────

const C = {
  sidebar:       "#2e3a47",
  sidebarHover:  "#3a4857",
  sidebarActive: "#3f5468",
  sidebarText:   "#b8c8d8",
  sidebarMuted:  "#7a8fa0",
  appBg:         "#f0ede8",
  topBar:        "#ffffff",
  listBg:        "#e4e0d9",
  listDragBg:    "#d8e8dc",
  cardBg:        "#ffffff",
  border:        "#d8d4cc",
  accent:        "#5a7f78",
  accentLight:   "#e8f0ee",
  textDark:      "#2c3440",
  textMid:       "#5a6472",
  textLight:     "#8a96a4",
  overdueBg:     "#f5e8e8",
  overdueText:   "#9a5050",
  doneBg:        "#e8f0ec",
  doneText:      "#4a7860",
  deleteBg:      "#f5eaea",
  deleteText:    "#9a5050",
  ownerBg:       "#e8f0ec",
  ownerText:     "#4a7860",
  editorBg:      "#e8edf5",
  editorText:    "#3a5478",
};

// ─── Constants ────────────────────────────────────────────────────────────────

const LABEL_PRESETS = [
  { id: "green",  name: "On Track",  color: "#4e8068" },
  { id: "blue",   name: "Feature",   color: "#4a6f96" },
  { id: "yellow", name: "At Risk",   color: "#9a8040" },
  { id: "red",    name: "Blocked",   color: "#9a5050" },
  { id: "purple", name: "Research",  color: "#7060a0" },
  { id: "orange", name: "Bug",       color: "#a06040" },
];

const BOARD_COLORS = [
  "#5a7f78","#4a6f96","#7060a0","#9a7040","#6a8060","#7a5060",
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

const initials = (name = "") =>
  name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2) || "?";

const normalizeCard = (c) => ({
  ...c,
  dueDate:   c.due_date || "",
  checklist: (c.checklist_items || []).sort((a, b) => a.position - b.position),
});

const normalizeLists = (rawLists) =>
  (rawLists || [])
    .sort((a, b) => a.position - b.position)
    .map(l => ({ ...l, cards: (l.cards || []).sort((a, b) => a.position - b.position).map(normalizeCard) }));

// ─── App ─────────────────────────────────────────────────────────────────────

export default function App({ user, profile, onSignOut }) {
  const [boards, setBoards]               = useState([]);
  const [currentBoardId, setCurrentBoard] = useState(null);
  const [lists, setLists]                 = useState([]);
  const [members, setMembers]             = useState([]);
  const [automations, setAutomations]     = useState([]);
  const [myRole, setMyRole]               = useState(null);
  const [loading, setLoading]             = useState(true);
  const [boardLoading, setBoardLoading]   = useState(false);
  const [filterLabels, setFilterLabels]   = useState([]);
  const [activeModal, setActiveModal]     = useState(null);
  const [view, setView]                   = useState("board");
  const [addingList, setAddingList]       = useState(false);
  const [newListName, setNewListName]     = useState("");
  const [showMembers, setShowMembers]     = useState(false);
  const [editingBoardId, setEditingBoardId]     = useState(null);
  const [editingBoardName, setEditingBoardName] = useState("");
  const [contextMenu, setContextMenu]           = useState(null); // { x, y, boardId }
  const dragRef      = useRef(null);
  const boardScrollRef = useRef(null);
  const panRef       = useRef({ active: false, startX: 0, scrollLeft: 0, moved: false });

  const currentBoard = boards.find(b => b.id === currentBoardId);
  const isOwner  = myRole === "owner";
  const canEdit  = myRole === "owner" || myRole === "editor";

  // ── Fetch boards ──────────────────────────────────────────────────────────

  useEffect(() => {
    fetchBoards();
  }, [user.id]);

  const fetchBoards = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("board_members")
      .select("role, boards(id, name, color)")
      .eq("user_id", user.id);

    if (!error && data) {
      const normalized = data.map(m => ({ ...m.boards, role: m.role }));
      setBoards(normalized);
      if (normalized.length > 0 && !currentBoardId) {
        setCurrentBoard(normalized[0].id);
      }
    }
    setLoading(false);
  };

  // ── Fetch board data ──────────────────────────────────────────────────────

  useEffect(() => {
    if (!currentBoardId) return;
    fetchBoardData(currentBoardId);
    fetchMembers(currentBoardId);
    fetchAutomations(currentBoardId);
    const board = boards.find(b => b.id === currentBoardId);
    setMyRole(board?.role || null);
  }, [currentBoardId]);

  const fetchBoardData = async (boardId) => {
    setBoardLoading(true);
    const { data, error } = await supabase
      .from("lists")
      .select("*, cards(*, checklist_items(*))")
      .eq("board_id", boardId)
      .order("position", { ascending: true });
    if (!error) setLists(normalizeLists(data));
    setBoardLoading(false);
  };

  const fetchMembers = async (boardId) => {
    const { data } = await supabase
      .from("board_members")
      .select("role, profiles(id, email, display_name)")
      .eq("board_id", boardId);
    setMembers((data || []).map(m => ({ ...m.profiles, role: m.role })));
  };

  const fetchAutomations = async (boardId) => {
    const { data } = await supabase
      .from("automations")
      .select("*")
      .eq("board_id", boardId);
    setAutomations((data || []).map(a => ({
      id: a.id, active: a.active, label: a.label,
      trigger: { type: "move_to_list", listName: a.trigger_list_name },
      action: a.action_type === "mark_complete"
        ? { type: "mark_complete" }
        : { type: "add_label", labelId: a.action_label_id },
    })));
  };

  // ── Board CRUD ────────────────────────────────────────────────────────────

  const addBoard = async (name) => {
    const color = BOARD_COLORS[boards.length % BOARD_COLORS.length];
    const { data: board, error } = await supabase
      .rpc("create_board_for_user", { board_name: name.trim(), board_color: color });
    if (error || !board) {
      alert("Failed to create board: " + (error?.message || "unknown error"));
      return;
    }
    const newBoard = { ...board, role: "owner" };
    setBoards(prev => [...prev, newBoard]);
    setCurrentBoard(board.id);
    setView("board");
  };

  const renameBoard = async (boardId, name) => {
    if (!name.trim()) return;
    await supabase.from("boards").update({ name: name.trim() }).eq("id", boardId);
    setBoards(prev => prev.map(b => b.id === boardId ? { ...b, name: name.trim() } : b));
    setEditingBoardId(null);
  };

  const deleteBoard = async (boardId) => {
    if (!window.confirm("Delete this board and everything on it? This can't be undone.")) return;
    await supabase.from("boards").delete().eq("id", boardId);
    const remaining = boards.filter(b => b.id !== boardId);
    setBoards(remaining);
    if (currentBoardId === boardId) {
      setCurrentBoard(remaining[0]?.id || null);
      setLists([]);
    }
  };

  // ── List CRUD ─────────────────────────────────────────────────────────────

  const addList = async () => {
    if (!newListName.trim() || !currentBoardId) return;
    const position = lists.length;
    const { data, error } = await supabase
      .from("lists")
      .insert({ board_id: currentBoardId, name: newListName.trim(), position })
      .select()
      .single();
    if (!error && data) setLists(prev => [...prev, { ...data, cards: [] }]);
    setNewListName("");
    setAddingList(false);
  };

  const renameList = async (listId, name) => {
    if (!name.trim()) return;
    await supabase.from("lists").update({ name: name.trim() }).eq("id", listId);
    setLists(prev => prev.map(l => l.id === listId ? { ...l, name: name.trim() } : l));
  };

  const deleteList = async (listId) => {
    if (!window.confirm("Delete this list and all its cards? This can't be undone.")) return;
    await supabase.from("lists").delete().eq("id", listId);
    setLists(prev => prev.filter(l => l.id !== listId));
  };

  // ── Card CRUD ─────────────────────────────────────────────────────────────

  const addCard = async (listId, title) => {
    const list = lists.find(l => l.id === listId);
    const position = list?.cards.length || 0;
    const { data, error } = await supabase
      .from("cards")
      .insert({ list_id: listId, title, position })
      .select()
      .single();
    if (!error && data) {
      const card = normalizeCard(data);
      setLists(prev => prev.map(l => l.id === listId ? { ...l, cards: [...l.cards, card] } : l));
    }
  };

  const updateCard = async (listId, cardId, updates) => {
    // Separate checklist from card fields
    const { checklist, dueDate, ...cardFields } = updates;
    const dbUpdates = { ...cardFields };
    if (dueDate !== undefined) dbUpdates.due_date = dueDate || null;

    // Update card fields
    if (Object.keys(dbUpdates).length > 0) {
      await supabase.from("cards").update(dbUpdates).eq("id", cardId);
    }

    // Sync checklist items
    if (checklist !== undefined) {
      // Delete removed items
      const existingCard = lists.find(l => l.id === listId)?.cards.find(c => c.id === cardId);
      const removedIds = (existingCard?.checklist || [])
        .filter(i => !checklist.find(c => c.id === i.id))
        .map(i => i.id);
      if (removedIds.length > 0) {
        await supabase.from("checklist_items").delete().in("id", removedIds);
      }
      // Upsert remaining
      for (let i = 0; i < checklist.length; i++) {
        const item = checklist[i];
        if (item.id.startsWith("_")) {
          // New item (local uid)
          const { data } = await supabase
            .from("checklist_items")
            .insert({ card_id: cardId, text: item.text, done: item.done, position: i })
            .select().single();
          if (data) {
            checklist[i] = { ...item, id: data.id };
          }
        } else {
          await supabase.from("checklist_items").update({ done: item.done, text: item.text }).eq("id", item.id);
        }
      }
    }

    // Update local state
    setLists(prev => prev.map(l => l.id === listId
      ? { ...l, cards: l.cards.map(c => c.id === cardId ? { ...c, ...updates, checklist: checklist ?? c.checklist } : c) }
      : l));
  };

  const deleteCard = async (listId, cardId) => {
    await supabase.from("cards").delete().eq("id", cardId);
    setLists(prev => prev.map(l => l.id === listId ? { ...l, cards: l.cards.filter(c => c.id !== cardId) } : l));
    setActiveModal(null);
  };

  const moveCard = async (cardId, srcListId, destListId) => {
    let movedCard = null;
    setLists(prev => {
      const next = prev.map(l => {
        if (l.id === srcListId) {
          movedCard = l.cards.find(c => c.id === cardId);
          return { ...l, cards: l.cards.filter(c => c.id !== cardId) };
        }
        return l;
      });
      if (!movedCard) return prev;
      return next.map(l =>
        l.id === destListId ? { ...l, cards: [...l.cards, movedCard] } : l
      );
    });
    await supabase.from("cards").update({ list_id: destListId }).eq("id", cardId);
    setActiveModal(prev => prev ? { ...prev, listId: destListId } : null);
  };

  // ── Drag & Drop ───────────────────────────────────────────────────────────

  const handleDragStart = (e, cardId, listId) => {
    dragRef.current = { cardId, listId };
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDrop = async (e, targetListId) => {
    e.preventDefault();
    if (!dragRef.current) return;
    const { cardId, listId: srcListId } = dragRef.current;
    dragRef.current = null;
    if (srcListId === targetListId) return;

    let movedCard = null;
    let newLists = lists.map(l => {
      if (l.id === srcListId) {
        movedCard = l.cards.find(c => c.id === cardId);
        return { ...l, cards: l.cards.filter(c => c.id !== cardId) };
      }
      return l;
    });
    if (!movedCard) return;

    // Run active automations
    const targetList = newLists.find(l => l.id === targetListId);
    if (targetList) {
      for (const auto of automations.filter(a => a.active)) {
        if (auto.trigger.type === "move_to_list" && targetList.name === auto.trigger.listName) {
          if (auto.action.type === "mark_complete") movedCard = { ...movedCard, completed: true };
          if (auto.action.type === "add_label" && !movedCard.labels.includes(auto.action.labelId))
            movedCard = { ...movedCard, labels: [...movedCard.labels, auto.action.labelId] };
        }
      }
      // Persist automation side-effects
      await supabase.from("cards").update({ completed: movedCard.completed, labels: movedCard.labels }).eq("id", cardId);
    }

    newLists = newLists.map(l =>
      l.id === targetListId ? { ...l, cards: [...l.cards, movedCard] } : l
    );
    setLists(newLists);
    await supabase.from("cards").update({ list_id: targetListId }).eq("id", cardId);
  };

  // ── Automation CRUD ───────────────────────────────────────────────────────

  const addAutomation = async (triggerListName, actionType, actionLabelId) => {
    if (!currentBoardId) return;
    const actionName = actionType === "mark_complete"
      ? "Mark as complete"
      : `Add label: ${LABEL_PRESETS.find(l => l.id === actionLabelId)?.name}`;
    const label = `When moved to "${triggerListName}" → ${actionName}`;
    const { data } = await supabase
      .from("automations")
      .insert({
        board_id: currentBoardId,
        active: true,
        trigger_list_name: triggerListName,
        action_type: actionType,
        action_label_id: actionLabelId || null,
        label,
      })
      .select().single();
    if (data) {
      setAutomations(prev => [...prev, {
        id: data.id, active: true, label,
        trigger: { type: "move_to_list", listName: triggerListName },
        action: actionType === "mark_complete" ? { type: "mark_complete" } : { type: "add_label", labelId: actionLabelId },
      }]);
    }
  };

  const toggleAutomation = async (id) => {
    const auto = automations.find(a => a.id === id);
    if (!auto) return;
    await supabase.from("automations").update({ active: !auto.active }).eq("id", id);
    setAutomations(prev => prev.map(a => a.id === id ? { ...a, active: !a.active } : a));
  };

  const deleteAutomation = async (id) => {
    await supabase.from("automations").delete().eq("id", id);
    setAutomations(prev => prev.filter(a => a.id !== id));
  };

  // ── Member management ─────────────────────────────────────────────────────

  const inviteMember = async (email, role) => {
    const { data: found } = await supabase
      .from("profiles")
      .select("id, email, display_name")
      .eq("email", email.trim().toLowerCase())
      .maybeSingle();
    if (!found) return { error: "No account found with that email. Ask them to sign up first." };
    const alreadyMember = members.find(m => m.id === found.id);
    if (alreadyMember) return { error: "That person is already a member of this board." };
    const { error } = await supabase
      .from("board_members")
      .insert({ board_id: currentBoardId, user_id: found.id, role });
    if (error) return { error: error.message };
    setMembers(prev => [...prev, { ...found, role }]);
    return { error: null };
  };

  const changeMemberRole = async (memberId, newRole) => {
    await supabase.from("board_members")
      .update({ role: newRole })
      .eq("board_id", currentBoardId)
      .eq("user_id", memberId);
    setMembers(prev => prev.map(m => m.id === memberId ? { ...m, role: newRole } : m));
  };

  const removeMember = async (memberId) => {
    await supabase.from("board_members")
      .delete()
      .eq("board_id", currentBoardId)
      .eq("user_id", memberId);
    setMembers(prev => prev.filter(m => m.id !== memberId));
  };

  // ── Derived ───────────────────────────────────────────────────────────────

  const visibleCards = (cards) =>
    filterLabels.length === 0 ? cards : cards.filter(c => filterLabels.every(l => c.labels?.includes(l)));

  const findCard = (cardId) => {
    for (const list of lists) {
      const card = list.cards.find(c => c.id === cardId);
      if (card) return { card, listId: list.id };
    }
    return null;
  };

  const modalData = activeModal ? findCard(activeModal.cardId) : null;

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div style={{ height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: C.appBg, fontFamily: "'Inter', system-ui, sans-serif" }}>
        <div style={{ color: C.textMid, fontSize: 14 }}>Loading…</div>
      </div>
    );
  }

  return (
    <div style={{ fontFamily: "'Inter', system-ui, sans-serif", height: "100vh", display: "flex", overflow: "hidden", background: C.appBg }}>

      {/* ══ SIDEBAR ══ */}
      <aside style={{ width: 220, background: C.sidebar, display: "flex", flexDirection: "column", flexShrink: 0 }}>

        {/* Logo + user */}
        <div style={{ padding: "16px 18px 12px", borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
          <span style={{ fontWeight: 900, fontSize: 17, color: "#ffffff", letterSpacing: -0.5 }}>✦ Boardly</span>
          <div style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8 }}>
            <div style={{ width: 26, height: 26, borderRadius: "50%", background: C.accent, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, color: "white", flexShrink: 0 }}>
              {initials(profile?.display_name || profile?.email)}
            </div>
            <span style={{ fontSize: 12, color: C.sidebarText, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {profile?.display_name || profile?.email}
            </span>
          </div>
        </div>

        {/* Boards */}
        <div style={{ flex: 1, overflowY: "auto", padding: "12px 0" }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: C.sidebarMuted, letterSpacing: 1, textTransform: "uppercase", padding: "0 18px 8px" }}>
            Your Boards
          </div>

          {boards.map(b => {
            const active  = b.id === currentBoardId && view === "board";
            const editing = editingBoardId === b.id;
            return (
              <div key={b.id}>
                {editing ? (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 10px 4px 18px" }}>
                    <span style={{ width: 9, height: 9, borderRadius: "50%", background: b.color, flexShrink: 0 }} />
                    <input autoFocus value={editingBoardName}
                      onChange={e => setEditingBoardName(e.target.value)}
                      onBlur={() => renameBoard(b.id, editingBoardName)}
                      onKeyDown={e => { if (e.key === "Enter") renameBoard(b.id, editingBoardName); if (e.key === "Escape") setEditingBoardId(null); }}
                      style={{ flex: 1, background: "rgba(255,255,255,0.12)", border: "1px solid rgba(255,255,255,0.25)", borderRadius: 5, color: "white", fontSize: 13, padding: "3px 7px", outline: "none", fontFamily: "inherit", minWidth: 0 }}
                    />
                  </div>
                ) : (
                  <button
                    onClick={() => { setCurrentBoard(b.id); setView("board"); }}
                    onContextMenu={e => { e.preventDefault(); if (b.role === "owner") setContextMenu({ x: e.clientX, y: e.clientY, boardId: b.id, boardName: b.name }); }}
                    style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "8px 18px", background: active ? C.sidebarActive : "transparent", border: "none", cursor: "pointer", textAlign: "left", transition: "background 0.15s" }}
                    onMouseEnter={e => { if (!active) e.currentTarget.style.background = C.sidebarHover; }}
                    onMouseLeave={e => { if (!active) e.currentTarget.style.background = "transparent"; }}>
                    <span style={{ width: 9, height: 9, borderRadius: "50%", background: b.color, flexShrink: 0, opacity: 0.9 }} />
                    <span style={{ fontSize: 13, color: active ? "#fff" : C.sidebarText, fontWeight: active ? 600 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                      {b.name}
                    </span>
                    <span style={{ fontSize: 10, padding: "1px 5px", borderRadius: 4, background: b.role === "owner" ? "rgba(90,127,120,0.4)" : "rgba(74,111,150,0.4)", color: "rgba(255,255,255,0.7)", fontWeight: 600, flexShrink: 0 }}>
                      {b.role}
                    </span>
                  </button>
                )}
              </div>
            );
          })}

          <button
            onClick={() => { const n = prompt("New board name?"); if (n?.trim()) addBoard(n.trim()); }}
            style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "8px 18px", background: "transparent", border: "none", cursor: "pointer", textAlign: "left" }}
            onMouseEnter={e => e.currentTarget.style.background = C.sidebarHover}
            onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
            <span style={{ width: 9, height: 9, borderRadius: "50%", border: `1.5px dashed ${C.sidebarMuted}`, flexShrink: 0 }} />
            <span style={{ fontSize: 13, color: C.sidebarMuted }}>New board…</span>
          </button>
        </div>

        {/* Bottom links */}
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.07)", padding: "8px 0 10px" }}>
          <SidebarBtn active={view === "automations"} onClick={() => setView(v => v === "automations" ? "board" : "automations")}>
            ⚡ Automations
            {automations.filter(a => a.active).length > 0 && (
              <span style={{ marginLeft: "auto", background: "rgba(255,255,255,0.15)", borderRadius: 10, padding: "1px 7px", fontSize: 11, color: C.sidebarText }}>
                {automations.filter(a => a.active).length}
              </span>
            )}
          </SidebarBtn>
          <SidebarBtn onClick={onSignOut}>← Sign out</SidebarBtn>
        </div>
      </aside>

      {/* ══ MAIN ══ */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>

        {/* Top bar */}
        <div style={{ background: C.topBar, borderBottom: `1px solid ${C.border}`, padding: "0 18px", height: 50, display: "flex", alignItems: "center", gap: 14, flexShrink: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: currentBoard?.color || C.accent }} />
            <span style={{ fontWeight: 700, fontSize: 14, color: C.textDark }}>
              {view === "automations" ? "Automations" : currentBoard?.name || ""}
            </span>
          </div>

          <div style={{ width: 1, height: 18, background: C.border }} />

          {/* Label filters */}
          <div style={{ display: "flex", gap: 5, alignItems: "center", flex: 1, overflowX: "auto" }}>
            <span style={{ fontSize: 10, color: C.textLight, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, whiteSpace: "nowrap" }}>Filter</span>
            {LABEL_PRESETS.map(l => {
              const on = filterLabels.includes(l.id);
              return (
                <button key={l.id}
                  onClick={() => setFilterLabels(prev => on ? prev.filter(x => x !== l.id) : [...prev, l.id])}
                  style={{ background: on ? l.color : l.color + "18", color: on ? "white" : l.color, border: `1.5px solid ${l.color}80`, borderRadius: 20, padding: "2px 10px", fontSize: 11, cursor: "pointer", fontWeight: 600, transition: "all 0.15s", whiteSpace: "nowrap" }}>
                  {l.name}
                </button>
              );
            })}
            {filterLabels.length > 0 && (
              <button onClick={() => setFilterLabels([])} style={{ fontSize: 11, color: C.textLight, background: "none", border: "none", cursor: "pointer", whiteSpace: "nowrap" }}>
                Clear ×
              </button>
            )}
          </div>

          {/* Members button */}
          {currentBoard && (
            <button onClick={() => setShowMembers(true)}
              style={{ display: "flex", alignItems: "center", gap: 7, background: "none", border: `1px solid ${C.border}`, borderRadius: 8, padding: "5px 12px", cursor: "pointer", fontSize: 12, color: C.textMid, fontWeight: 600, flexShrink: 0, fontFamily: "inherit" }}>
              <span>👥</span>
              Members
              <span style={{ background: C.border, borderRadius: 8, padding: "0 5px", fontSize: 11, color: C.textLight }}>{members.length}</span>
            </button>
          )}
        </div>

        {/* Board content */}
        {boardLoading ? (
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ color: C.textMid, fontSize: 14 }}>Loading board…</span>
          </div>
        ) : view === "board" ? (
          <div
            ref={boardScrollRef}
            style={{ flex: 1, overflowX: "auto", overflowY: "hidden", padding: "16px 16px 0", display: "flex", gap: 12, alignItems: "flex-start", cursor: panRef.current.active ? "grabbing" : "grab", userSelect: "none" }}
            onMouseDown={e => {
              if (e.button !== 0) return;
              // Only pan when clicking directly on the board background (not on a list/card child)
              if (e.target !== e.currentTarget) return;
              panRef.current = { active: true, startX: e.clientX, scrollLeft: boardScrollRef.current.scrollLeft, moved: false };
            }}
            onMouseMove={e => {
              if (!panRef.current.active) return;
              const dx = e.clientX - panRef.current.startX;
              if (Math.abs(dx) > 3) panRef.current.moved = true;
              if (panRef.current.moved) boardScrollRef.current.scrollLeft = panRef.current.scrollLeft - dx;
            }}
            onMouseUp={() => { panRef.current.active = false; }}
            onMouseLeave={() => { panRef.current.active = false; }}
          >
            {lists.map(list => (
              <KanbanList
                key={list.id}
                list={list}
                visibleCards={visibleCards(list.cards)}
                canEdit={canEdit}
                isOwner={isOwner}
                onDragStart={handleDragStart}
                onDrop={handleDrop}
                onAddCard={addCard}
                onOpenCard={cardId => setActiveModal({ cardId, listId: list.id })}
                onRenameList={renameList}
                onDeleteList={deleteList}
              />
            ))}

            {/* Add list */}
            {canEdit && (
              <div style={{ minWidth: 256, flexShrink: 0, background: "rgba(255,255,255,0.5)", borderRadius: 11, padding: 10, border: `1px dashed ${C.border}` }}>
                {addingList ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <input autoFocus value={newListName} onChange={e => setNewListName(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") addList(); if (e.key === "Escape") { setAddingList(false); setNewListName(""); } }}
                      placeholder="List name…"
                      style={{ padding: "8px 10px", borderRadius: 8, border: `1.5px solid ${C.accent}`, outline: "none", fontSize: 13, fontFamily: "inherit", color: C.textDark }} />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button onClick={addList} style={{ background: C.accent, color: "white", border: "none", borderRadius: 7, padding: "6px 14px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Add</button>
                      <button onClick={() => { setAddingList(false); setNewListName(""); }} style={{ background: "none", border: "none", color: C.textLight, cursor: "pointer", fontSize: 20 }}>×</button>
                    </div>
                  </div>
                ) : (
                  <button onClick={() => setAddingList(true)}
                    style={{ width: "100%", background: "none", border: "none", color: C.textMid, cursor: "pointer", fontSize: 13, textAlign: "left", padding: "5px 4px", borderRadius: 6 }}
                    onMouseEnter={e => e.currentTarget.style.color = C.textDark}
                    onMouseLeave={e => e.currentTarget.style.color = C.textMid}>
                    + Add another list
                  </button>
                )}
              </div>
            )}
            <div style={{ minWidth: 16, flexShrink: 0 }} />
          </div>
        ) : (
          <AutomationsView
            automations={automations}
            lists={lists}
            isOwner={isOwner}
            onAdd={addAutomation}
            onToggle={toggleAutomation}
            onDelete={deleteAutomation}
          />
        )}
      </div>

      {/* ── Board context menu ── */}
      {contextMenu && (
        <div
          style={{ position: "fixed", inset: 0, zIndex: 999 }}
          onClick={() => setContextMenu(null)}
          onContextMenu={e => { e.preventDefault(); setContextMenu(null); }}>
          <div style={{ position: "fixed", top: contextMenu.y, left: contextMenu.x, background: "white", borderRadius: 9, boxShadow: "0 8px 24px rgba(0,0,0,0.15)", border: `1px solid ${C.border}`, overflow: "hidden", minWidth: 160, zIndex: 1000 }}>
            <button
              onClick={() => { setEditingBoardId(contextMenu.boardId); setEditingBoardName(contextMenu.boardName); setContextMenu(null); }}
              style={{ width: "100%", padding: "10px 16px", background: "none", border: "none", textAlign: "left", fontSize: 13, color: C.textDark, cursor: "pointer", display: "flex", alignItems: "center", gap: 9, fontFamily: "inherit" }}
              onMouseEnter={e => e.currentTarget.style.background = C.appBg}
              onMouseLeave={e => e.currentTarget.style.background = "none"}>
              ✎ Rename board
            </button>
            <div style={{ height: 1, background: C.border }} />
            <button
              onClick={() => { deleteBoard(contextMenu.boardId); setContextMenu(null); }}
              style={{ width: "100%", padding: "10px 16px", background: "none", border: "none", textAlign: "left", fontSize: 13, color: C.deleteText, cursor: "pointer", display: "flex", alignItems: "center", gap: 9, fontFamily: "inherit" }}
              onMouseEnter={e => e.currentTarget.style.background = C.deleteBg}
              onMouseLeave={e => e.currentTarget.style.background = "none"}>
              🗑 Delete board
            </button>
          </div>
        </div>
      )}

      {/* ── Card modal ── */}
      {activeModal && modalData && (
        <CardModal
          card={modalData.card}
          listId={modalData.listId}
          lists={lists}
          canEdit={canEdit}
          onUpdate={updates => updateCard(modalData.listId, modalData.card.id, updates)}
          onDelete={() => deleteCard(modalData.listId, modalData.card.id)}
          onMove={destListId => moveCard(modalData.card.id, modalData.listId, destListId)}
          onClose={() => setActiveModal(null)}
        />
      )}

      {/* ── Members modal ── */}
      {showMembers && currentBoard && (
        <MembersModal
          members={members}
          isOwner={isOwner}
          currentUserId={user.id}
          onInvite={inviteMember}
          onChangeRole={changeMemberRole}
          onRemove={removeMember}
          onClose={() => setShowMembers(false)}
        />
      )}
    </div>
  );
}

// ─── SidebarBtn helper ────────────────────────────────────────────────────────

function SidebarBtn({ active, onClick, children }) {
  return (
    <button onClick={onClick}
      style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "7px 18px", background: active ? C.sidebarActive : "transparent", border: "none", cursor: "pointer", textAlign: "left", color: active ? "white" : C.sidebarText, fontSize: 13, fontWeight: active ? 600 : 400, fontFamily: "inherit", transition: "background 0.15s" }}
      onMouseEnter={e => { if (!active) e.currentTarget.style.background = C.sidebarHover; }}
      onMouseLeave={e => { if (!active) e.currentTarget.style.background = "transparent"; }}>
      {children}
    </button>
  );
}

// ─── KanbanList ───────────────────────────────────────────────────────────────

function KanbanList({ list, visibleCards, canEdit, isOwner, onDragStart, onDrop, onAddCard, onOpenCard, onRenameList, onDeleteList }) {
  const [addingCard, setAddingCard]     = useState(false);
  const [newCardTitle, setNewCardTitle] = useState("");
  const [dragOver, setDragOver]         = useState(false);
  const [listMenu, setListMenu]         = useState(null); // { x, y }
  const [renamingList, setRenamingList] = useState(false);
  const [renameVal, setRenameVal]       = useState(list.name);

  const handleAdd = () => {
    if (newCardTitle.trim()) { onAddCard(list.id, newCardTitle.trim()); setNewCardTitle(""); setAddingCard(false); }
  };

  const commitRename = () => {
    if (renameVal.trim() && renameVal.trim() !== list.name) onRenameList(list.id, renameVal.trim());
    setRenamingList(false);
  };

  const isOverdue = d => d && new Date(d) < new Date();

  return (
    <>
    {/* List context menu */}
    {listMenu && (
      <div style={{ position: "fixed", inset: 0, zIndex: 999 }}
        onClick={() => setListMenu(null)}
        onContextMenu={e => { e.preventDefault(); setListMenu(null); }}>
        <div style={{ position: "fixed", top: listMenu.y, left: listMenu.x, background: "white", borderRadius: 9, boxShadow: "0 8px 24px rgba(0,0,0,0.15)", border: `1px solid ${C.border}`, overflow: "hidden", minWidth: 160, zIndex: 1000 }}>
          <button
            onClick={() => { setListMenu(null); setRenameVal(list.name); setRenamingList(true); }}
            style={{ width: "100%", padding: "10px 16px", background: "none", border: "none", textAlign: "left", fontSize: 13, color: C.textDark, cursor: "pointer", display: "flex", alignItems: "center", gap: 9, fontFamily: "inherit" }}
            onMouseEnter={e => e.currentTarget.style.background = C.appBg}
            onMouseLeave={e => e.currentTarget.style.background = "none"}>
            ✎ Rename list
          </button>
          <div style={{ height: 1, background: C.border }} />
          <button
            onClick={() => { setListMenu(null); onDeleteList(list.id); }}
            style={{ width: "100%", padding: "10px 16px", background: "none", border: "none", textAlign: "left", fontSize: 13, color: C.deleteText, cursor: "pointer", display: "flex", alignItems: "center", gap: 9, fontFamily: "inherit" }}
            onMouseEnter={e => e.currentTarget.style.background = C.deleteBg}
            onMouseLeave={e => e.currentTarget.style.background = "none"}>
            🗑 Delete list
          </button>
        </div>
      </div>
    )}

    <div
      style={{ minWidth: 262, maxWidth: 262, flexShrink: 0, background: dragOver ? C.listDragBg : C.listBg, borderRadius: 11, display: "flex", flexDirection: "column", maxHeight: "calc(100vh - 106px)", transition: "background 0.15s", border: dragOver ? `1.5px dashed ${C.accent}` : `1.5px solid ${C.border}` }}
      onDragOver={e => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={e => { setDragOver(false); onDrop(e, list.id); }}>

      <div
        style={{ padding: "10px 12px 7px", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}
        onContextMenu={e => { e.preventDefault(); if (isOwner) setListMenu({ x: e.clientX, y: e.clientY }); }}>
        {renamingList ? (
          <input
            autoFocus
            value={renameVal}
            onChange={e => setRenameVal(e.target.value)}
            onBlur={commitRename}
            onKeyDown={e => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setRenamingList(false); }}
            style={{ flex: 1, fontWeight: 700, fontSize: 13, border: "none", borderBottom: `2px solid ${C.accent}`, outline: "none", color: C.textDark, fontFamily: "inherit", background: "transparent", padding: "0 0 1px", marginRight: 8 }}
          />
        ) : (
          <span style={{ fontWeight: 700, fontSize: 13, color: C.textDark, flex: 1 }}>{list.name}</span>
        )}
        <span style={{ background: "rgba(0,0,0,0.07)", borderRadius: 10, padding: "1px 7px", fontSize: 11, color: C.textMid, fontWeight: 600, flexShrink: 0 }}>{list.cards.length}</span>
      </div>

      <div style={{ overflowY: "auto", padding: "0 8px", flex: 1, display: "flex", flexDirection: "column", gap: 7 }}>
        {visibleCards.map(card => (
          <div key={card.id}
            draggable={canEdit}
            onDragStart={e => canEdit && onDragStart(e, card.id, list.id)}
            onClick={() => onOpenCard(card.id)}
            style={{ background: C.cardBg, borderRadius: 8, padding: "10px 12px", cursor: "pointer", boxShadow: "0 1px 2px rgba(0,0,0,0.06)", border: `1px solid ${C.border}`, opacity: card.completed ? 0.6 : 1, transition: "box-shadow 0.15s, transform 0.1s" }}
            onMouseEnter={e => { e.currentTarget.style.boxShadow = "0 3px 10px rgba(0,0,0,0.1)"; e.currentTarget.style.transform = "translateY(-1px)"; }}
            onMouseLeave={e => { e.currentTarget.style.boxShadow = "0 1px 2px rgba(0,0,0,0.06)"; e.currentTarget.style.transform = "none"; }}>

            {(card.labels || []).length > 0 && (
              <div style={{ display: "flex", gap: 4, marginBottom: 7, flexWrap: "wrap" }}>
                {card.labels.map(lid => {
                  const lbl = LABEL_PRESETS.find(l => l.id === lid);
                  return lbl ? <span key={lid} style={{ background: lbl.color + "55", border: `1px solid ${lbl.color}80`, borderRadius: 3, height: 5, width: 30, display: "inline-block" }} title={lbl.name} /> : null;
                })}
              </div>
            )}

            <span style={{ fontSize: 13, color: C.textDark, fontWeight: 500, textDecoration: card.completed ? "line-through" : "none", lineHeight: 1.45 }}>{card.title}</span>

            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
              {card.dueDate && (
                <span style={{ fontSize: 11, padding: "2px 6px", borderRadius: 4, background: isOverdue(card.dueDate) && !card.completed ? C.overdueBg : "#f0ede8", color: isOverdue(card.dueDate) && !card.completed ? C.overdueText : C.textLight, fontWeight: 600 }}>
                  📅 {card.dueDate}
                </span>
              )}
              {card.checklist?.length > 0 && (
                <span style={{ fontSize: 11, color: card.checklist.every(i => i.done) ? C.doneText : C.textLight, fontWeight: 600 }}>
                  ☑ {card.checklist.filter(i => i.done).length}/{card.checklist.length}
                </span>
              )}
              {card.description && <span style={{ fontSize: 12, color: C.textLight }}>≡</span>}
              {card.completed && <span style={{ fontSize: 11, color: C.doneText, fontWeight: 700, marginLeft: "auto" }}>✓</span>}
            </div>
          </div>
        ))}
        <div style={{ height: 4 }} />
      </div>

      {canEdit && (
        <div style={{ padding: "5px 8px 9px", flexShrink: 0 }}>
          {addingCard ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <textarea autoFocus value={newCardTitle} onChange={e => setNewCardTitle(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleAdd(); } if (e.key === "Escape") { setAddingCard(false); setNewCardTitle(""); } }}
                placeholder="Card title…" rows={2}
                style={{ padding: "7px 9px", borderRadius: 7, border: `1.5px solid ${C.accent}`, resize: "none", outline: "none", fontSize: 13, fontFamily: "inherit", width: "100%", boxSizing: "border-box", color: C.textDark }} />
              <div style={{ display: "flex", gap: 7 }}>
                <button onClick={handleAdd} style={{ background: C.accent, color: "white", border: "none", borderRadius: 7, padding: "5px 13px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Add</button>
                <button onClick={() => { setAddingCard(false); setNewCardTitle(""); }} style={{ background: "none", border: "none", color: C.textLight, cursor: "pointer", fontSize: 20 }}>×</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setAddingCard(true)}
              style={{ width: "100%", background: "none", border: "none", color: C.textMid, cursor: "pointer", fontSize: 12, textAlign: "left", padding: "4px 5px", borderRadius: 6, transition: "color 0.1s" }}
              onMouseEnter={e => e.currentTarget.style.color = C.textDark}
              onMouseLeave={e => e.currentTarget.style.color = C.textMid}>
              + Add a card
            </button>
          )}
        </div>
      )}
    </div>
    </>
  );
}

// ─── CardModal ────────────────────────────────────────────────────────────────

function CardModal({ card, listId, lists, canEdit, onUpdate, onDelete, onMove, onClose }) {
  const [title, setTitle]             = useState(card.title);
  const [description, setDescription] = useState(card.description || "");
  const [dueDate, setDueDate]         = useState(card.dueDate || "");
  const [checklist, setChecklist]     = useState(card.checklist || []);
  const [newItem, setNewItem]         = useState("");

  const uid = () => "_" + Math.random().toString(36).slice(2, 9);
  const save = (extra = {}) => onUpdate({ title, description, dueDate, checklist, ...extra });

  const addItem = () => {
    if (!newItem.trim()) return;
    const updated = [...checklist, { id: uid(), text: newItem.trim(), done: false }];
    setChecklist(updated);
    onUpdate({ checklist: updated });
    setNewItem("");
  };

  const toggleItem = id => {
    const updated = checklist.map(i => i.id === id ? { ...i, done: !i.done } : i);
    setChecklist(updated);
    onUpdate({ checklist: updated });
  };

  const removeItem = id => {
    const updated = checklist.filter(i => i.id !== id);
    setChecklist(updated);
    onUpdate({ checklist: updated });
  };

  const toggleLabel = labelId => {
    const labels = (card.labels || []).includes(labelId)
      ? (card.labels || []).filter(l => l !== labelId)
      : [...(card.labels || []), labelId];
    onUpdate({ labels });
  };

  const doneCount = checklist.filter(i => i.done).length;
  const pct = checklist.length ? Math.round((doneCount / checklist.length) * 100) : 0;

  const inputStyle = { padding: "9px 11px", borderRadius: 8, border: `1px solid ${C.border}`, outline: "none", fontSize: 13, fontFamily: "inherit", color: C.textDark, background: "white" };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(30,40,50,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 20 }}
      onClick={e => { if (e.target === e.currentTarget) { save(); onClose(); } }}>

      <div style={{ background: "#f8f6f2", borderRadius: 14, width: "100%", maxWidth: 620, maxHeight: "88vh", overflowY: "auto", boxShadow: "0 20px 50px rgba(0,0,0,0.2)", border: `1px solid ${C.border}` }}>

        <div style={{ padding: "20px 20px 0", display: "flex", gap: 10, alignItems: "flex-start" }}>
          <span style={{ fontSize: 20, marginTop: 3 }}>🗂</span>
          {canEdit
            ? <input value={title} onChange={e => setTitle(e.target.value)} onBlur={() => save()}
                style={{ flex: 1, fontSize: 18, fontWeight: 700, border: "none", outline: "none", color: C.textDark, fontFamily: "inherit", background: "transparent" }} />
            : <span style={{ flex: 1, fontSize: 18, fontWeight: 700, color: C.textDark }}>{title}</span>
          }
          <button onClick={() => { save(); onClose(); }}
            style={{ background: C.border, border: "none", borderRadius: 7, width: 32, height: 32, cursor: "pointer", fontSize: 18, color: C.textMid, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>×</button>
        </div>
        <div style={{ padding: "3px 20px 0 50px", fontSize: 12, color: C.textLight }}>
          in <strong style={{ color: C.textMid }}>{lists.find(l => l.id === listId)?.name}</strong>
        </div>

        <div style={{ display: "flex", padding: "16px 20px 20px", gap: 20 }}>

          {/* Left */}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 20 }}>
            <Section label="Description">
              {canEdit
                ? <textarea value={description} onChange={e => setDescription(e.target.value)} onBlur={() => save()}
                    placeholder="Add a description…" rows={3}
                    style={{ ...inputStyle, width: "100%", resize: "vertical", boxSizing: "border-box" }} />
                : <p style={{ fontSize: 13, color: C.textDark, margin: 0, lineHeight: 1.5 }}>{description || <em style={{ color: C.textLight }}>No description</em>}</p>
              }
            </Section>

            <Section label={`Checklist${checklist.length ? ` · ${doneCount}/${checklist.length}` : ""}`}>
              {checklist.length > 0 && (
                <div style={{ marginBottom: 10 }}>
                  <div style={{ height: 4, background: C.border, borderRadius: 4, overflow: "hidden", marginBottom: 3 }}>
                    <div style={{ width: `${pct}%`, height: "100%", background: pct === 100 ? C.doneText : C.accent, borderRadius: 4, transition: "width 0.3s" }} />
                  </div>
                  <span style={{ fontSize: 11, color: C.textLight }}>{pct}%</span>
                </div>
              )}
              {checklist.map(item => (
                <div key={item.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 6px", borderRadius: 6 }}
                  onMouseEnter={e => e.currentTarget.style.background = "#ece9e3"}
                  onMouseLeave={e => e.currentTarget.style.background = "none"}>
                  <input type="checkbox" checked={item.done} onChange={() => canEdit && toggleItem(item.id)} disabled={!canEdit}
                    style={{ width: 15, height: 15, cursor: canEdit ? "pointer" : "default", accentColor: C.accent, flexShrink: 0 }} />
                  <span style={{ flex: 1, fontSize: 13, textDecoration: item.done ? "line-through" : "none", color: item.done ? C.textLight : C.textDark }}>{item.text}</span>
                  {canEdit && <button onClick={() => removeItem(item.id)} style={{ background: "none", border: "none", color: C.border, cursor: "pointer", fontSize: 14, padding: "0 3px" }}>×</button>}
                </div>
              ))}
              {canEdit && (
                <div style={{ display: "flex", gap: 7, marginTop: 8 }}>
                  <input value={newItem} onChange={e => setNewItem(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") addItem(); }}
                    placeholder="Add item…"
                    style={{ flex: 1, ...inputStyle, padding: "7px 10px" }} />
                  <button onClick={addItem} style={{ background: C.accent, color: "white", border: "none", borderRadius: 7, padding: "7px 13px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>+</button>
                </div>
              )}
            </Section>
          </div>

          {/* Right */}
          <div style={{ width: 162, flexShrink: 0, display: "flex", flexDirection: "column", gap: 16 }}>
            <Section label="Due Date">
              <input type="date" value={dueDate} disabled={!canEdit}
                onChange={e => { setDueDate(e.target.value); onUpdate({ dueDate: e.target.value }); }}
                style={{ ...inputStyle, width: "100%", padding: "6px 8px", boxSizing: "border-box", fontSize: 12 }} />
            </Section>

            <Section label="Labels">
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {LABEL_PRESETS.map(l => {
                  const on = (card.labels || []).includes(l.id);
                  return (
                    <label key={l.id} style={{ display: "flex", alignItems: "center", gap: 7, cursor: canEdit ? "pointer" : "default" }}>
                      <input type="checkbox" checked={on} onChange={() => canEdit && toggleLabel(l.id)} disabled={!canEdit}
                        style={{ accentColor: l.color, width: 14, height: 14 }} />
                      <span style={{ background: on ? l.color + "33" : l.color + "18", color: l.color, border: `1px solid ${l.color}60`, borderRadius: 4, padding: "2px 8px", fontSize: 11, fontWeight: 700 }}>
                        {l.name}
                      </span>
                    </label>
                  );
                })}
              </div>
            </Section>

            {canEdit && (
              <button onClick={() => onUpdate({ completed: !card.completed })}
                style={{ background: card.completed ? C.doneBg : "#ece9e3", color: card.completed ? C.doneText : C.textMid, border: "none", borderRadius: 8, padding: "8px 11px", cursor: "pointer", fontSize: 12, fontWeight: 600, textAlign: "left" }}>
                {card.completed ? "✓ Completed" : "○ Mark complete"}
              </button>
            )}

            {canEdit && (
              <Section label="Move to list">
                <select onChange={e => { if (e.target.value) onMove(e.target.value); }} defaultValue=""
                  style={{ ...inputStyle, width: "100%", padding: "6px 8px", fontSize: 12, boxSizing: "border-box", cursor: "pointer" }}>
                  <option value="">Select…</option>
                  {lists.filter(l => l.id !== listId).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </Section>
            )}

            {canEdit && (
              <button onClick={onDelete}
                style={{ marginTop: "auto", background: C.deleteBg, color: C.deleteText, border: "none", borderRadius: 8, padding: "8px 11px", cursor: "pointer", fontSize: 12, fontWeight: 600, textAlign: "left" }}>
                🗑 Delete card
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── MembersModal ─────────────────────────────────────────────────────────────

function MembersModal({ members, isOwner, currentUserId, onInvite, onChangeRole, onRemove, onClose }) {
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole]   = useState("editor");
  const [inviting, setInviting]       = useState(false);
  const [error, setError]             = useState(null);
  const [success, setSuccess]         = useState(null);

  const handleInvite = async (e) => {
    e.preventDefault();
    setInviting(true); setError(null); setSuccess(null);
    const { error } = await onInvite(inviteEmail, inviteRole);
    if (error) { setError(error); }
    else { setSuccess(`${inviteEmail} added as ${inviteRole}.`); setInviteEmail(""); }
    setInviting(false);
  };

  const inputStyle = { padding: "8px 10px", borderRadius: 7, border: `1px solid ${C.border}`, outline: "none", fontSize: 13, fontFamily: "inherit", color: C.textDark, background: "white" };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(30,40,50,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 20 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>

      <div style={{ background: "#f8f6f2", borderRadius: 14, width: "100%", maxWidth: 480, maxHeight: "80vh", overflowY: "auto", boxShadow: "0 20px 50px rgba(0,0,0,0.2)", border: `1px solid ${C.border}` }}>

        <div style={{ padding: "20px 20px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: `1px solid ${C.border}` }}>
          <span style={{ fontSize: 16, fontWeight: 700, color: C.textDark }}>👥 Board Members</span>
          <button onClick={onClose} style={{ background: C.border, border: "none", borderRadius: 7, width: 30, height: 30, cursor: "pointer", fontSize: 17, color: C.textMid, display: "flex", alignItems: "center", justifyContent: "center" }}>×</button>
        </div>

        {/* Member list */}
        <div style={{ padding: "14px 20px" }}>
          {members.map(m => (
            <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 11, padding: "9px 0", borderBottom: `1px solid ${C.border}` }}>
              <div style={{ width: 34, height: 34, borderRadius: "50%", background: m.role === "owner" ? C.accent : "#7060a0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700, color: "white", flexShrink: 0 }}>
                {initials(m.display_name || m.email)}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: C.textDark, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {m.display_name || m.email}
                  {m.id === currentUserId && <span style={{ fontSize: 10, color: C.textLight, marginLeft: 6 }}>(you)</span>}
                </div>
                <div style={{ fontSize: 11, color: C.textLight, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.email}</div>
              </div>

              {isOwner && m.id !== currentUserId ? (
                <select value={m.role} onChange={e => onChangeRole(m.id, e.target.value)}
                  style={{ ...inputStyle, padding: "4px 8px", fontSize: 12, cursor: "pointer" }}>
                  <option value="owner">Owner</option>
                  <option value="editor">Editor</option>
                </select>
              ) : (
                <span style={{ background: m.role === "owner" ? C.ownerBg : C.editorBg, color: m.role === "owner" ? C.ownerText : C.editorText, borderRadius: 6, padding: "3px 9px", fontSize: 12, fontWeight: 700 }}>
                  {m.role}
                </span>
              )}

              {isOwner && m.id !== currentUserId && (
                <button onClick={() => onRemove(m.id)}
                  style={{ background: "none", border: "none", color: C.textLight, cursor: "pointer", fontSize: 16, padding: "0 3px", flexShrink: 0 }}
                  title="Remove member">×</button>
              )}
            </div>
          ))}
        </div>

        {/* Invite section */}
        {isOwner && (
          <div style={{ padding: "14px 20px 20px", borderTop: `1px solid ${C.border}` }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.textMid, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 12 }}>Invite Member</div>

            {error && <div style={{ background: C.deleteBg, color: C.deleteText, borderRadius: 7, padding: "8px 12px", fontSize: 12, marginBottom: 10 }}>{error}</div>}
            {success && <div style={{ background: C.doneBg, color: C.doneText, borderRadius: 7, padding: "8px 12px", fontSize: 12, marginBottom: 10 }}>{success}</div>}

            <form onSubmit={handleInvite} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input type="email" value={inviteEmail} onChange={e => setInviteEmail(e.target.value)}
                placeholder="colleague@example.com" required
                style={{ flex: 1, minWidth: 180, ...inputStyle }} />
              <select value={inviteRole} onChange={e => setInviteRole(e.target.value)}
                style={{ ...inputStyle, padding: "8px 8px", cursor: "pointer" }}>
                <option value="editor">Editor</option>
                <option value="owner">Owner</option>
              </select>
              <button type="submit" disabled={inviting}
                style={{ background: inviting ? C.border : C.accent, color: "white", border: "none", borderRadius: 7, padding: "8px 16px", cursor: inviting ? "default" : "pointer", fontSize: 13, fontWeight: 700, fontFamily: "inherit" }}>
                {inviting ? "…" : "Invite"}
              </button>
            </form>
            <p style={{ fontSize: 11, color: C.textLight, marginTop: 8 }}>
              They must already have a Boardly account to be invited.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── AutomationsView ──────────────────────────────────────────────────────────

function AutomationsView({ automations, lists, isOwner, onAdd, onToggle, onDelete }) {
  const [showForm, setShowForm]       = useState(false);
  const [triggerList, setTriggerList] = useState("");
  const [action, setAction]           = useState("mark_complete");
  const [actionLabel, setActionLabel] = useState("green");

  const handleAdd = () => {
    if (!triggerList) return;
    onAdd(triggerList, action, action === "add_label" ? actionLabel : null);
    setTriggerList(""); setAction("mark_complete"); setActionLabel("green");
    setShowForm(false);
  };

  const sel = { padding: "7px 10px", borderRadius: 7, border: `1px solid ${C.border}`, fontSize: 13, outline: "none", cursor: "pointer", background: "white", color: C.textDark, fontFamily: "inherit" };

  return (
    <div style={{ flex: 1, padding: "26px 28px", overflowY: "auto" }}>
      <div style={{ maxWidth: 560 }}>
        <p style={{ color: C.textMid, fontSize: 13, margin: "0 0 20px" }}>
          Rules that trigger automatically when cards are moved between lists.
          {!isOwner && <em style={{ color: C.textLight }}> Only owners can manage automations.</em>}
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          {automations.length === 0 && !showForm && (
            <div style={{ color: C.textLight, fontSize: 13, padding: "14px 0" }}>No automations yet.</div>
          )}

          {automations.map(auto => (
            <div key={auto.id} style={{ background: "white", borderRadius: 10, padding: "12px 16px", display: "flex", alignItems: "center", gap: 11, border: `1px solid ${C.border}`, opacity: auto.active ? 1 : 0.5 }}>
              <span>⚡</span>
              <span style={{ flex: 1, fontSize: 13, color: C.textDark }}>{auto.label}</span>
              {isOwner && <>
                <div style={{ width: 32, height: 18, background: auto.active ? C.accent : C.border, borderRadius: 9, position: "relative", cursor: "pointer", flexShrink: 0, transition: "background 0.2s" }}
                  onClick={() => onToggle(auto.id)}>
                  <div style={{ width: 12, height: 12, background: "white", borderRadius: 6, position: "absolute", top: 3, left: auto.active ? 17 : 3, transition: "left 0.2s", boxShadow: "0 1px 2px rgba(0,0,0,0.15)" }} />
                </div>
                <button onClick={() => onDelete(auto.id)} style={{ background: "none", border: "none", color: C.border, cursor: "pointer", fontSize: 17, padding: "0 2px" }}>×</button>
              </>}
            </div>
          ))}

          {isOwner && (showForm ? (
            <div style={{ background: "white", borderRadius: 10, padding: 18, border: `1.5px solid ${C.accent}`, display: "flex", flexDirection: "column", gap: 13 }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: C.textDark }}>New Rule</div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, color: C.textMid }}>When moved to</span>
                <select value={triggerList} onChange={e => setTriggerList(e.target.value)} style={sel}>
                  <option value="">Select list…</option>
                  {lists.map(l => <option key={l.id} value={l.name}>{l.name}</option>)}
                </select>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, color: C.textMid }}>Then</span>
                <select value={action} onChange={e => setAction(e.target.value)} style={sel}>
                  <option value="mark_complete">Mark as complete</option>
                  <option value="add_label">Add label</option>
                </select>
                {action === "add_label" && (
                  <select value={actionLabel} onChange={e => setActionLabel(e.target.value)} style={sel}>
                    {LABEL_PRESETS.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                )}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={handleAdd} style={{ background: C.accent, color: "white", border: "none", borderRadius: 7, padding: "7px 18px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>Save</button>
                <button onClick={() => setShowForm(false)} style={{ background: "none", border: "none", color: C.textLight, cursor: "pointer", fontSize: 13, padding: "7px 10px" }}>Cancel</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setShowForm(true)}
              style={{ background: "white", border: `1.5px dashed ${C.border}`, borderRadius: 10, padding: "12px 16px", cursor: "pointer", color: C.textMid, fontSize: 13, textAlign: "left", fontFamily: "inherit", transition: "border-color 0.15s" }}
              onMouseEnter={e => e.currentTarget.style.borderColor = C.accent}
              onMouseLeave={e => e.currentTarget.style.borderColor = C.border}>
              + Add automation rule
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Section helper ───────────────────────────────────────────────────────────

function Section({ label, children }) {
  return (
    <div>
      <div style={{ fontSize: 10, fontWeight: 700, color: C.textLight, textTransform: "uppercase", letterSpacing: 0.7, marginBottom: 7 }}>{label}</div>
      {children}
    </div>
  );
}
