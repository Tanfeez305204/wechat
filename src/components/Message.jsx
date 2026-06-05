import { useRef } from "react";

function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export default function Message({ message, mine, otherInitials = "U", replyTo, onReply }) {
  const startXRef = useRef(0);
  const status = message.seen_at ? "Seen" : "Sent";
  const statusMark = message.seen_at ? "\u2713\u2713" : "\u2713";

  const handlePointerDown = (event) => {
    startXRef.current = event.clientX;
  };

  const handlePointerUp = (event) => {
    const deltaX = event.clientX - startXRef.current;
    if (deltaX < -48) {
      onReply?.(message);
    }
  };

  return (
    <article
      className={`bubble-row ${mine ? "sent" : "received"}`}
      data-message-id={message.id}
      data-seen={message.seen_at ? "true" : "false"}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      {!mine ? <div className="avatar">{otherInitials}</div> : null}
      <div className={`bubble ${message.message_type === "image" ? "image-bubble" : ""}`}>
        {replyTo ? (
          <div className="reply-preview in-bubble">
            <strong>{replyTo.user_id === message.user_id ? replyTo.name : replyTo.email}</strong>
            <span>{replyTo.message_type === "image" ? "Image" : replyTo.text}</span>
          </div>
        ) : null}

        {message.message_type === "image" && message.image_url ? (
          <img className="message-image" src={message.image_url} alt="Shared" />
        ) : null}

        {message.text && message.text !== "[image]" ? <p>{message.text}</p> : null}

        <div className="bubble-meta">
          {formatTime(message.created_at)}
          {mine ? (
            <span className={`double-tick ${message.seen_at ? "seen" : "sent"}`}>
              {statusMark} {status}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}
