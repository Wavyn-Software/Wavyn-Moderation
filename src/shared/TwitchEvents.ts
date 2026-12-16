// src/shared/TwitchEvents.ts

/** Qué avisos del canal llegarán. Los que no, es porque a la cuenta conectada le falta su permiso. */
export interface TwitchEvents {
    /** Seguidores nuevos. */
    follows: boolean;
    /** Todas las acciones de moderación, con quién las hace. */
    moderation: boolean;
    /** Cuándo se activa y se desactiva el modo escudo. */
    shield: boolean;
    /**
     * Las recompensas reclamadas: todas, si el canal es el de la cuenta; si no (`text`), solo las que llevan un mensaje, que
     * salen en el chat. `reconnect`: es su canal, pero falta el permiso.
     */
    rewards: "all" | "text" | "reconnect";
}
