export interface AutoModMessage {
    id: string;
    platform: "Twitch";
    user: {
        id: string;
        username: string;
        displayName: string;
    };
    message: string;
    heldAt: number;
    level: number;
    category?: string;
}
