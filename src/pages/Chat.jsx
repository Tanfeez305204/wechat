import { ArrowLeft, Edit3, LogOut, MoreVertical, Phone, Plus, Search, Send } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import AudioCall from "../components/AudioCall.jsx";
import Message from "../components/Message.jsx";
import { supabase } from "../supabase.js";

function initialsFrom(value = "U") {
  return value
    .split(/[ @._-]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "U";
}

function formatPreviewTime(value) {
  if (!value) return "";
  const date = new Date(value);
  const today = new Date();
  if (date.toDateString() !== today.toDateString()) return "Yesterday";
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit"
  }).format(date).toLowerCase();
}

export default function Chat({ user }) {
  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState("");
  const [messages, setMessages] = useState([]);
  const [lastMessages, setLastMessages] = useState({});
  const [text, setText] = useState("");
  const [newChatEmail, setNewChatEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [callOpen, setCallOpen] = useState(false);
  const [chatScreenOpen, setChatScreenOpen] = useState(false);
  const listRef = useRef(null);

  const displayName = user.user_metadata?.full_name || user.email;
  const avatarUrl = user.user_metadata?.avatar_url || "";
  const myInitials = useMemo(() => initialsFrom(displayName), [displayName]);
  const activeConversation = conversations.find((item) => item.id === activeConversationId);
  const activeTitle = activeConversation?.other?.display_name || activeConversation?.other?.email || "Select Chat";
  const activeInitials = initialsFrom(activeTitle);

  const saveProfile = async () => {
    await supabase.from("profiles").upsert({
      id: user.id,
      email: user.email.toLowerCase(),
      display_name: displayName,
      photo_url: avatarUrl,
      updated_at: new Date().toISOString()
    });
  };

  const loadLastMessages = async (ids) => {
    if (!ids.length) {
      setLastMessages({});
      return;
    }

    const { data } = await supabase
      .from("messages")
      .select("conversation_id, text, created_at, user_id")
      .in("conversation_id", ids)
      .order("created_at", { ascending: false });

    const next = {};
    (data || []).forEach((message) => {
      if (!next[message.conversation_id]) next[message.conversation_id] = message;
    });
    setLastMessages(next);
  };

  const loadConversations = async () => {
    const { data: ownRows, error } = await supabase
      .from("conversation_participants")
      .select("conversation_id, conversations(id, updated_at, created_at)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      setNotice(error.message);
      return;
    }

    const ids = [...new Set((ownRows || []).map((row) => row.conversation_id))];
    if (!ids.length) {
      setConversations([]);
      setActiveConversationId("");
      setLastMessages({});
      return;
    }

    const { data: participantRows } = await supabase
      .from("conversation_participants")
      .select("conversation_id, profiles(id, email, display_name, photo_url)")
      .in("conversation_id", ids);

    const nextConversations = ids.map((id) => {
      const other = participantRows
        ?.filter((row) => row.conversation_id === id)
        .map((row) => row.profiles)
        .find((profile) => profile?.id !== user.id);
      const own = ownRows.find((row) => row.conversation_id === id);

      return {
        id,
        updated_at: own?.conversations?.updated_at,
        created_at: own?.conversations?.created_at,
        other
      };
    });

    setConversations(nextConversations);
    setActiveConversationId((current) => current || nextConversations[0]?.id || "");
    loadLastMessages(ids);
  };

  useEffect(() => {
    saveProfile().then(loadConversations);

    const channel = supabase
      .channel(`conversation-list-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversation_participants" }, loadConversations)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, loadConversations)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, loadConversations)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user.id]);

  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return undefined;
    }

    let active = true;

    const loadMessages = async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("conversation_id", activeConversationId)
        .order("created_at", { ascending: true })
        .limit(250);

      if (!error && active) setMessages(data || []);
    };

    loadMessages();

    const channel = supabase
      .channel(`messages-${activeConversationId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "messages", filter: `conversation_id=eq.${activeConversationId}` },
        loadMessages
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [activeConversationId]);

  useEffect(() => {
    listRef.current?.scrollTo({
      top: listRef.current.scrollHeight,
      behavior: "smooth"
    });
  }, [messages, chatScreenOpen]);

  useEffect(() => {
    const unseen = messages.filter((message) => message.user_id !== user.id && !message.seen_at);
    unseen.forEach((message) => {
      supabase
        .from("messages")
        .update({ seen_at: new Date().toISOString() })
        .eq("id", message.id)
        .is("seen_at", null)
        .then(() => {});
    });
  }, [messages, user.id]);

  const startChat = async (event) => {
    event.preventDefault();
    const cleanEmail = newChatEmail.trim().toLowerCase();
    if (!cleanEmail) return;

    setNotice("");
    const { data, error } = await supabase.rpc("create_direct_conversation", {
      other_email: cleanEmail
    });

    if (error) {
      setNotice(error.message);
      return;
    }

    setNewChatEmail("");
    await loadConversations();
    setActiveConversationId(data);
    setChatScreenOpen(true);
  };

  const openChat = (id) => {
    setActiveConversationId(id);
    setChatScreenOpen(true);
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    const clean = text.trim();
    if (!clean || !activeConversationId) return;

    setText("");
    await supabase.from("messages").insert({
      conversation_id: activeConversationId,
      text: clean,
      user_id: user.id,
      email: user.email,
      name: displayName,
      photo_url: avatarUrl,
      delivered_at: new Date().toISOString(),
      seen_at: null
    });

    await supabase
      .from("conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", activeConversationId);
  };

  return (
    <main className="chat-shell">
      <section className={`screen screen-chats ${!chatScreenOpen ? "active" : ""}`}>
        <header className="messages-header">
          <span>Messages</span>
          <div className="messages-actions">
            <button aria-label="Logout" title="Logout" onClick={() => supabase.auth.signOut()}>
              <LogOut size={19} />
            </button>
            <button aria-label="New chat" title="New chat">
              <Edit3 size={19} />
            </button>
          </div>
        </header>

        <form className="search-bar" onSubmit={startChat}>
          <div className="search-wrap">
            <Search size={16} />
            <input
              value={newChatEmail}
              onChange={(event) => setNewChatEmail(event.target.value)}
              placeholder="Start chat by email..."
              type="email"
            />
            <button aria-label="Start chat">
              <Plus size={16} />
            </button>
          </div>
        </form>

        {notice ? <div className="notice-bar compact">{notice}</div> : null}

        <div className="contacts-list">
          {conversations.map((conversation) => {
            const other = conversation.other;
            const title = other?.display_name || other?.email || "Private User";
            const short = initialsFrom(title);
            const latest = lastMessages[conversation.id];
            const preview = latest?.text || "Tap to open private chat";

            return (
              <button
                key={conversation.id}
                className={`contact-item ${conversation.id === activeConversationId ? "active" : ""}`}
                onClick={() => openChat(conversation.id)}
              >
                <span className="contact-avatar">{other?.photo_url ? <img src={other.photo_url} alt="" /> : short}</span>
                <span className="contact-info">
                  <span className="contact-name">{title}</span>
                  <span className="contact-preview">{preview}</span>
                </span>
                <span className="contact-meta">
                  <span className="contact-time">{formatPreviewTime(latest?.created_at || conversation.updated_at)}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className={`screen screen-chat ${chatScreenOpen ? "active" : ""}`}>
        <header className="topbar">
          <button className="back-btn" onClick={() => setChatScreenOpen(false)} aria-label="Back">
            <ArrowLeft size={20} />
          </button>
          <div className="topbar-avatar">{activeInitials}</div>
          <div className="topbar-info">
            <div className="topbar-name">{activeTitle}</div>
            <div className="topbar-status">{activeConversationId ? "Online" : "Select a chat"}</div>
          </div>
          <div className="topbar-icons">
            <button onClick={() => setCallOpen(true)} aria-label="Audio call" disabled={!activeConversationId}>
              <Phone size={20} />
            </button>
            <button aria-label="More">
              <MoreVertical size={20} />
            </button>
          </div>
        </header>

        <div className="chat-area" ref={listRef}>
          <div className="date-divider">Today</div>
          {activeConversationId ? (
            messages.map((message) => (
              <Message
                key={message.id}
                message={message}
                mine={message.user_id === user.id}
                otherInitials={activeInitials}
              />
            ))
          ) : (
            <div className="empty-chat">
              <strong>No chat selected</strong>
              <span>Kisi registered user ka email daal kar private chat start karo.</span>
            </div>
          )}
        </div>

        <form className="input-area" onSubmit={sendMessage}>
          <button type="button" className="attach-btn" aria-label="Attach">+</button>
          <input
            className="msg-input"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={activeConversationId ? "Message likho..." : "Pehle chat select karo"}
            autoComplete="off"
            disabled={!activeConversationId}
          />
          <button className="send-btn" aria-label="Send" disabled={!activeConversationId}>
            <Send size={18} />
          </button>
        </form>
      </section>

      {callOpen && activeConversationId ? (
        <AudioCall user={user} conversationId={activeConversationId} onClose={() => setCallOpen(false)} />
      ) : null}
    </main>
  );
}
