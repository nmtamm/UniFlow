import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Modal } from '@/components/modals';
import { Button } from '@/components/ui';
import { discordServers, addDiscordBot, clearTempDiscordServers } from '@/services/api/projects';
import type { Server } from '@/types';
import { useSession } from '@/hooks/useSession';

interface ServerModalProps {
    onClose: () => void;
    onSelect: (server: Server) => void;
}
async function addBot(selectedServerId: string) {
    try {
        const url = await addDiscordBot('discord', selectedServerId);
        console.log('Bot invitation URL:', url);
        if (url) {
            window.location.href = url;
        } else {
            console.error('Failed to get the bot invitation URL.');
        }
    }
    catch (error) {
        console.error('Error adding bot to Discord server:', error);
    }
}

export function ServerModal({
    onClose,
    onSelect
}: ServerModalProps) {
    const [selectedServer, setSelectedServer] = useState<Server | null>(null);
    const session = useSession();
    console.log('Session in ServerModal:', session);
    const user_id = session?.session?.member.id;

    if (!user_id) {
        throw new Error('User ID is not available in session');
    }
    const serversQuery = useQuery({
        queryKey: ['discord', 'servers'],
        queryFn: () => discordServers(user_id),
    });
    console.log('Selected Server', selectedServer?.id, selectedServer?.name)
    async function handleClose() {
        onClose();
        setSelectedServer(null);
        if (!user_id) {
            throw new Error('User ID is not available in session');
        }
        await clearTempDiscordServers(user_id);
    }

    return (
        <Modal
            open
            onClose={handleClose}
            icon="server"
            iconStyle="solid"
            title="Select a server/group"
            subtitle="Choose the server/group you want to connect to your project."
            maxWidth={560}
            footer={
                <>
                    <Button onClick={handleClose}>Cancel</Button>
                    <Button
                        variant="dark"
                        disabled={!selectedServer}
                        onClick={() => {
                            if (selectedServer) {
                                sessionStorage.setItem('serverName', selectedServer.name ?? 'Unknown Server');
                                sessionStorage.setItem('serverID', selectedServer.id);
                                addBot(selectedServer.id);
                            }
                        }}
                    >
                        Confirm selection →
                    </Button>
                </>
            }
        >
            {serversQuery.isLoading && (
                <div className="text-muted">Loading your Discord servers...</div>
            )}

            {serversQuery.error && (
                <div className="form-error">
                    {serversQuery.error.message || 'Failed to retrieve Discord servers.'}
                </div>
            )}

            {serversQuery.data && serversQuery.data.length === 0 && (
                <div className="text-muted">
                    No Discord servers found. Make sure you have authorized the application.
                </div>
            )}

            {serversQuery.data && serversQuery.data.length > 0 && (
                <div className="stack-sm">
                    {serversQuery.data.map((server: Server) => (
                        <div
                            key={server.id}
                            className="participant-row"
                            onClick={() => setSelectedServer(server)}
                            style={{
                                cursor: 'pointer',
                                border: selectedServer?.id === server.id
                                    ? '2px solid var(--accent)'
                                    : '1px solid var(--border)',
                                borderRadius: 8,
                                padding: 12,
                            }}
                        >
                            <div className="row" style={{ gap: 10 }}>
                                <div
                                    style={{
                                        width: 36,
                                        height: 36,
                                        borderRadius: 10,
                                        background: 'var(--surface-secondary)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <span>🎮</span>
                                </div>

                                <strong>{server.name}</strong>
                            </div>

                            <span>
                                {selectedServer?.id === server.id ? '✓' : '○'}
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </Modal>
    );
}