package main

import "encoding/binary"

type pcmWave struct {
	channels int
	rate     int
	samples  []byte
}

func parsePCM16(b []byte) (pcmWave, bool) {
	var wave pcmWave
	le := binary.LittleEndian
	if len(b) < 12 || string(b[:4]) != "RIFF" || string(b[8:12]) != "WAVE" ||
		int64(le.Uint32(b[4:8]))+8 != int64(len(b)) {
		return wave, false
	}
	for pos := 12; pos+8 <= len(b); {
		size := le.Uint32(b[pos+4:])
		key := string(b[pos : pos+4])
		pos += 8
		if uint64(size) > uint64(len(b)-pos) {
			return wave, false
		}
		chunk := b[pos : pos+int(size)]
		switch key {
		case "fmt ":
			if len(chunk) < 16 || le.Uint16(chunk) != 1 || le.Uint16(chunk[14:]) != 16 {
				return wave, false
			}
			wave.channels = int(le.Uint16(chunk[2:]))
			wave.rate = int(le.Uint32(chunk[4:]))
		case "data":
			wave.samples = chunk
		}
		pos += int(size + size%2)
	}
	if wave.channels < 1 || wave.channels > 2 || wave.rate < 8000 || wave.rate > 48000 {
		return wave, false
	}
	block := wave.channels * 2
	return wave, len(wave.samples) > 0 && len(wave.samples)%block == 0 && len(wave.samples) <= wave.rate*block*20
}

func waveDurationMs(b []byte) int {
	wave, ok := parsePCM16(b)
	if !ok {
		return 0
	}
	bytesPerSecond := wave.rate * wave.channels * 2
	return (len(wave.samples)*1000 + bytesPerSecond - 1) / bytesPerSecond
}

// Apply gain to the playback buffer. The original WAV on disk remains reusable.
func scalePCM16(samples []byte, volume int) {
	if volume == 100 {
		return
	}
	for offset := 0; offset < len(samples); offset += 2 {
		sample := int(int16(binary.LittleEndian.Uint16(samples[offset:])))
		binary.LittleEndian.PutUint16(samples[offset:], uint16(int16(sample*volume/100)))
	}
}
