import { ArrowLeft, Edit3, ImagePlus, LogOut, MoreVertical, Phone, Plus, Search, Send, X } from "lucide-react";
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
  const [unreadCounts, setUnreadCounts] = useState({});
  const [text, setText] = useState("");
  const [newChatEmail, setNewChatEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [callOpen, setCallOpen] = useState(false);
  const [chatScreenOpen, setChatScreenOpen] = useState(false);
  const [pageActive, setPageActive] = useState(() => document.visibilityState === "visible" && document.hasFocus());
  const [replyTo, setReplyTo] = useState(null);
  const listRef = useRef(null);
  const fileInputRef = useRef(null);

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
      setUnreadCounts({});
      setReplyTo(null);
      return;
    }

    const { data, error } = await supabase
      .from("messages")
      .select("id, conversation_id, text, created_at, user_id, seen_at")
      .in("conversation_id", ids)
      .order("created_at", { ascending: false });

    if (error) {
      setNotice(error.message);
      setLastMessages({});
      setUnreadCounts({});
      return;
    }

    const next = {};
    const unread = {};
    (data || []).forEach((message) => {
      if (!next[message.conversation_id]) next[message.conversation_id] = message;
      if (String(message.user_id) !== String(user.id) && !message.seen_at) {
        unread[message.conversation_id] = (unread[message.conversation_id] || 0) + 1;
      }
    });

    const { data: exactUnreadRows, error: exactUnreadError } = await supabase
      .from("messages")
      .select("conversation_id")
      .in("conversation_id", ids)
      .neq("user_id", user.id)
      .is("seen_at", null);

    if (exactUnreadError) {
      setNotice(exactUnreadError.message);
    } else {
      (exactUnreadRows || []).forEach((message) => {
        unread[message.conversation_id] = Math.max(
          unread[message.conversation_id] || 0,
          (exactUnreadRows || []).filter((row) => row.conversation_id === message.conversation_id).length
        );
      });
    }

    setLastMessages(next);
    setUnreadCounts(unread);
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
      setUnreadCounts({});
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
    const updatePageActive = () => {
      setPageActive(document.visibilityState === "visible" && document.hasFocus());
    };

    window.addEventListener("focus", updatePageActive);
    window.addEventListener("blur", updatePageActive);
    document.addEventListener("visibilitychange", updatePageActive);

    return () => {
      window.removeEventListener("focus", updatePageActive);
      window.removeEventListener("blur", updatePageActive);
      document.removeEventListener("visibilitychange", updatePageActive);
    };
  }, []);

  const markConversationSeen = () => {
    if (!chatScreenOpen || !activeConversationId || !pageActive) return;

    supabase
      .from("messages")
      .update({ seen_at: new Date().toISOString() })
      .eq("conversation_id", activeConversationId)
      .neq("user_id", user.id)
      .is("seen_at", null)
      .then(() => {});
  };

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
    setReplyTo(null);
    setChatScreenOpen(true);
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    const clean = text.trim();
    if (!clean || !activeConversationId) return;

    setText("");
    markConversationSeen();
    const payload = {
      conversation_id: activeConversationId,
      text: clean,
      message_type: "text",
      image_url: null,
      reply_to_id: replyTo?.id || null,
      user_id: user.id,
      email: user.email,
      name: displayName,
      photo_url: avatarUrl,
      delivered_at: null,
      seen_at: null
    };

    const { error } = await supabase.from("messages").insert(payload);

    if (error) {
      const legacyPayload = {
        conversation_id: activeConversationId,
        text: clean,
        user_id: user.id,
        email: user.email,
        name: displayName,
        photo_url: avatarUrl,
        delivered_at: null,
        seen_at: null
      };
      const { error: legacyError } = await supabase.from("messages").insert(legacyPayload);
      if (legacyError) {
        setText(clean);
        setNotice(legacyError.message || "Message send nahi ho paya.");
        return;
      }
      if (replyTo) {
        setNotice("Reply save karne ke liye updated supabase-schema.sql SQL Editor me run karo.");
      }
    }

    await supabase
      .from("conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", activeConversationId);

    setReplyTo(null);
  };

  const sendImage = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !activeConversationId) return;
    if (!file.type.startsWith("image/")) {
      setNotice("Sirf image file share kar sakte ho.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setNotice("Image 2 MB se chhoti honi chahiye.");
      return;
    }

    const imageUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    markConversationSeen();
    const { error } = await supabase.from("messages").insert({
      conversation_id: activeConversationId,
      text: "[image]",
      message_type: "image",
      image_url: imageUrl,
      reply_to_id: replyTo?.id || null,
      user_id: user.id,
      email: user.email,
      name: displayName,
      photo_url: avatarUrl,
      delivered_at: null,
      seen_at: null
    });

    if (error) {
      setNotice("Image share ke liye updated supabase-schema.sql SQL Editor me run karo.");
      return;
    }

    await supabase
      .from("conversations")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", activeConversationId);

    setReplyTo(null);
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
            const preview = latest?.text === "[image]" ? "Image" : latest?.text || "Tap to open private chat";
            const latestLooksUnread =
              latest && String(latest.user_id) !== String(user.id) && !latest.seen_at ? 1 : 0;
            const unreadCount = Math.max(unreadCounts[conversation.id] || 0, latestLooksUnread);
            const unreadLabel = unreadCount > 99 ? "99+" : unreadCount;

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
                  {unreadCount ? <span className="unread-badge">{unreadLabel}</span> : null}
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

        <div
          className="chat-area"
          ref={listRef}
        >
          <div className="date-divider">Today</div>
          {activeConversationId ? (
            messages.map((message) => (
              <Message
                key={message.id}
                message={message}
                mine={message.user_id === user.id}
                otherInitials={activeInitials}
                replyTo={messages.find((item) => item.id === message.reply_to_id)}
                onReply={(item) => setReplyTo(item)}
              />
            ))
          ) : (
            <div className="empty-chat">
              <strong>No chat selected</strong>
              <span>Kisi registered user ka email daal kar private chat start karo.</span>
            </div>
          )}
        </div>

        {replyTo ? (
          <div className="reply-preview composer-reply">
            <div>
              <strong>Replying to {replyTo.user_id === user.id ? "yourself" : activeTitle}</strong>
              <span>{replyTo.message_type === "image" ? "Image" : replyTo.text}</span>
            </div>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply">
              <X size={16} />
            </button>
          </div>
        ) : null}

        <form className="input-area" onSubmit={sendMessage}>
          <input ref={fileInputRef} className="file-input" type="file" accept="image/*" onChange={sendImage} />
          <button type="button" className="attach-btn" aria-label="Share image" onClick={() => fileInputRef.current?.click()}>
            <ImagePlus size={22} />
          </button>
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
