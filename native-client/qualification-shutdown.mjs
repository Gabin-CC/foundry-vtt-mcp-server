// Internal qualification-only shutdown, never a public Foundry operation.
export function closeQualificationClient({socket,dom,fence}){
 if(!socket?.connected||typeof socket.disconnect!=="function"||typeof dom?.window?.close!=="function"||typeof fence?.check!=="function")
   throw Error("Native qualification shutdown unavailable");
 fence.check();
 socket.disconnect();
 if(socket.connected)throw Error("Native socket did not disconnect");
 dom.window.close();
 return {shutdown:true,socketDisconnected:true,browserClosed:true};
}
