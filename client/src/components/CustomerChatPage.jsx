import ChatWorkspace from './ChatWorkspace'

export default function CustomerChatPage({ currentUser = null }) {
  return <ChatWorkspace currentUser={currentUser} />
}
