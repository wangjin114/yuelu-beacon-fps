/** Hard cap on players in one room, host included. */
export const MAX_PLAYERS = 4;
/**
 * Fixed room id. Everyone joins the same name, so the host never has to copy a
 * fresh code between sessions; only a second host on the same network needs a
 * suffixed id, and that one is shown in the lobby.
 */
export const DEFAULT_ROOM = 'yuelu-hnu';
