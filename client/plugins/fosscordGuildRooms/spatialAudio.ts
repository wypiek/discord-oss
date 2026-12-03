export type RoomUsers = ReadonlyMap<string, { position?: { x: number; y: number } }>;

type VoiceOutput = {
    id: string;
    audioContext: AudioContext;
    audioElement: HTMLAudioElement | null;
    stream: MediaStream;
    playAudio(element: HTMLAudioElement): Promise<void>;
};

type StereoOutput = {
    source: MediaStreamAudioSourceNode;
    pan: StereoPannerNode;
    gain: GainNode;
    destination: MediaStreamAudioDestinationNode;
    track: MediaStreamTrack;
};

const outputs = new Map<VoiceOutput, StereoOutput | null>();
let room: { listener: string; participants: RoomUsers } | undefined;

function disconnect(output: VoiceOutput, stereo: StereoOutput, restore: boolean) {
    if (restore && output.audioElement?.srcObject === stereo.destination.stream) {
        output.audioElement.srcObject = output.stream;
        void output.playAudio(output.audioElement);
    }
    stereo.source.disconnect();
    stereo.pan.disconnect();
    stereo.gain.disconnect();
    stereo.destination.stream.getTracks().forEach((track) => track.stop());
}

function update(output: VoiceOutput) {
    const { audioElement, audioContext } = output;
    const listener = room?.participants.get(room.listener)?.position;
    const speaker = room?.participants.get(output.id)?.position;
    const track = output.stream.getAudioTracks()[0];
    let stereo = outputs.get(output);
    if (!listener || !speaker || !track || !audioElement) {
        if (stereo) disconnect(output, stereo, true);
        outputs.set(output, null);
        return;
    }
    if (stereo && stereo.track !== track) {
        disconnect(output, stereo, false);
        stereo = null;
    }
    if (!stereo) {
        const source = audioContext.createMediaStreamSource(new MediaStream([track]));
        const pan = audioContext.createStereoPanner();
        const gain = audioContext.createGain();
        const destination = audioContext.createMediaStreamDestination();
        source.connect(pan).connect(gain).connect(destination);
        stereo = { source, pan, gain, destination, track };
        outputs.set(output, stereo);
        audioElement.srcObject = destination.stream;
        void output.playAudio(audioElement);
    }
    const horizontal = (speaker.x - listener.x) / 75;
    const distance = Math.hypot(speaker.x - listener.x, speaker.y - listener.y);
    stereo.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, horizontal)), audioContext.currentTime, 0.03);
    stereo.gain.gain.setTargetAtTime(1 / (1 + distance / 95), audioContext.currentTime, 0.06);
}

function safelyUpdate(output: VoiceOutput) {
    try {
        update(output);
    } catch {
        const stereo = outputs.get(output);
        if (stereo) disconnect(output, stereo, true);
        outputs.set(output, null);
    }
}

export function bindOutput(output: VoiceOutput, voice: boolean) {
    if (!voice) return;
    if (!outputs.has(output)) outputs.set(output, null);
    safelyUpdate(output);
}

export function unbindOutput(output: VoiceOutput) {
    const stereo = outputs.get(output);
    if (stereo) disconnect(output, stereo, false);
    outputs.delete(output);
}

export function updateRoomAudio(listener?: string, participants?: RoomUsers) {
    room = listener && participants ? { listener, participants } : undefined;
    for (const output of outputs.keys()) safelyUpdate(output);
}
