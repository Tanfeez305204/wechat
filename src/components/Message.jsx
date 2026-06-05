function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export default function Message({ message, mine, otherInitials = "U" }) {
  const status = message.seen_at ? "Seen" : "Sent";

  return (
    <article className={`bubble-row ${mine ? "sent" : "received"}`}>
      {!mine ? <div className="avatar">{otherInitials}</div> : null}
      <div className="bubble">
        <p>{message.text}</p>
        <div className="bubble-meta">
          {formatTime(message.created_at)}
          {mine ? <span className="double-tick">{status}</span> : null}
        </div>
      </div>
    </article>
  );
}
