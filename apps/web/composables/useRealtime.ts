import { SOCKET_NAMESPACE } from '@restudy/shared';
import { type Socket, io } from 'socket.io-client';

let sharedSocket: Socket | null = null;

function getSharedSocket(): Socket | null {
  if (!import.meta.client) {
    return null;
  }
  if (!sharedSocket) {
    const config = useRuntimeConfig();
    sharedSocket = io(`${config.public.wsUrl}${SOCKET_NAMESPACE}`, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });
  }
  return sharedSocket;
}

export function useRealtime() {
  function subscribeMap(onHandlers: (socket: Socket) => void): () => void {
    const socket = getSharedSocket();
    if (!socket) {
      return () => undefined;
    }

    const joinRoom = () => {
      socket.emit('subscribe:map');
    };

    onHandlers(socket);
    if (socket.connected) {
      joinRoom();
    }
    socket.on('connect', joinRoom);

    return () => {
      socket.off('connect', joinRoom);
      socket.emit('unsubscribe:map');
    };
  }

  function subscribeMeet(meetId: string, onHandlers: (socket: Socket) => void): () => void {
    const socket = getSharedSocket();
    if (!socket) {
      return () => undefined;
    }

    const joinRoom = () => {
      socket.emit('subscribe:meet', { meetId });
    };

    onHandlers(socket);
    if (socket.connected) {
      joinRoom();
    }
    socket.on('connect', joinRoom);

    return () => {
      socket.off('connect', joinRoom);
      socket.emit('unsubscribe:meet', { meetId });
    };
  }

  function subscribeKiosk(
    podId: string,
    token: string,
    onHandlers: (socket: Socket) => void,
  ): () => void {
    const socket = getSharedSocket();
    if (!socket) {
      return () => undefined;
    }

    const joinRoom = () => {
      socket.emit('subscribe:kiosk', { podId, token });
    };

    onHandlers(socket);
    if (socket.connected) {
      joinRoom();
    }
    socket.on('connect', joinRoom);

    return () => {
      socket.off('connect', joinRoom);
    };
  }

  return {
    getSocket: getSharedSocket,
    subscribeMap,
    subscribeMeet,
    subscribeKiosk,
  };
}
